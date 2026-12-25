//! Sauvegarde chiffrée au format ouvert age (age-encryption.org).
//!
//! La phrase de récupération donne une clé age ordinaire. Avec cette phrase, les fichiers
//! restent donc lisibles sans Train-it (voir docs/sauvegarde.md).
//! La base active ne quitte jamais son dossier : seules des copies chiffrées vont dans iCloud Drive.

use crate::{
    base::{self, Base},
    coffre::Coffre,
    erreur::{Erreur, Res},
    originaux, temps,
};
use age::secrecy::ExposeSecret;
use bech32::ToBase32;
use chrono::{Datelike, Local, NaiveDate};
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use std::collections::BTreeSet;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::str::FromStr;

const CLE_COFFRE: &str = "sauvegarde";
const DESTINATAIRE: &str = "sauvegarde.destinataire";
const DOSSIER: &str = "sauvegarde.dossier";
const DERNIERE: &str = "sauvegarde.derniere";
const DERNIER_ESSAI: &str = "sauvegarde.dernier_essai";
const JOURS_ENTRE_ESSAIS: i64 = 30;

#[derive(Serialize)]
pub struct Etat {
    pub active: bool,
    pub dossier: Option<String>,
    pub dossier_present: bool,
    pub derniere: Option<String>,
    pub dernier_essai: Option<String>,
}

#[derive(Serialize)]
pub struct Copie {
    pub fichier: String,
    pub jour: String,
    pub octets: u64,
}

pub fn dossier_icloud() -> Option<PathBuf> {
    let d = PathBuf::from(std::env::var_os("HOME")?).join("Library/Mobile Documents/com~apple~CloudDocs");
    d.is_dir().then(|| d.join("Train-it"))
}

pub fn etat(b: &Base) -> Res<Etat> {
    let dossier = dossier(b)?;
    Ok(Etat {
        active: b.reglage_local(DESTINATAIRE)?.is_some(),
        dossier_present: dossier.as_ref().is_some_and(|d| d.parent().is_some_and(Path::is_dir)),
        dossier: dossier.map(|d| d.display().to_string()),
        derniere: b.reglage_local(DERNIERE)?,
        dernier_essai: b.reglage_local(DERNIER_ESSAI)?,
    })
}

fn dossier(b: &Base) -> Res<Option<PathBuf>> {
    Ok(b.reglage_local(DOSSIER)?.map(PathBuf::from).or_else(dossier_icloud))
}

pub fn choisir_dossier(b: &Base, chemin: &str) -> Res<()> {
    if !Path::new(chemin).is_dir() {
        return Err(Erreur::DossierAbsent(chemin.into()));
    }
    b.regler_local(DOSSIER, &Path::new(chemin).join("Train-it").display().to_string())
}

/// Douze mots français, soit 128 bits tirés au hasard.
pub fn nouvelle_phrase() -> Res<String> {
    let m = bip39::Mnemonic::generate_in(bip39::Language::French, 12).map_err(|e| Erreur::Trousseau(e.to_string()))?;
    Ok(m.words().collect::<Vec<_>>().join(" "))
}

/// Accents, majuscules et espaces en trop ne comptent pas : la phrase est souvent recopiée d'un papier.
fn sans_accent(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter_map(|c| match c {
            '\u{300}'..='\u{36f}' => None,
            'à' | 'â' | 'ä' => Some('a'),
            'é' | 'è' | 'ê' | 'ë' => Some('e'),
            'î' | 'ï' => Some('i'),
            'ô' | 'ö' => Some('o'),
            'ù' | 'û' | 'ü' => Some('u'),
            'ç' => Some('c'),
            c => Some(c),
        })
        .collect()
}

fn identite(phrase: &str) -> Res<age::x25519::Identity> {
    let liste = bip39::Language::French.word_list();
    let mots = phrase
        .split_whitespace()
        .map(|m| {
            let m = sans_accent(m);
            liste.iter().find(|c| sans_accent(c) == m).copied().ok_or(Erreur::PhraseInvalide)
        })
        .collect::<Res<Vec<_>>>()?;
    let m = bip39::Mnemonic::parse_in_normalized(bip39::Language::French, &mots.join(" "))
        .map_err(|_| Erreur::PhraseInvalide)?;
    let mut cle = [0u8; 32];
    hkdf::Hkdf::<sha2::Sha256>::new(None, &m.to_entropy())
        .expand(b"train-it sauvegarde v1", &mut cle)
        .map_err(|_| Erreur::PhraseInvalide)?;
    let texte = bech32::encode("age-secret-key-", cle.to_base32(), bech32::Variant::Bech32)
        .map_err(|_| Erreur::PhraseInvalide)?;
    age::x25519::Identity::from_str(&texte.to_uppercase()).map_err(|_| Erreur::PhraseInvalide)
}

/// Active la sauvegarde. La phrase est redonnée par la personne, preuve qu'elle l'a notée.
pub fn activer(b: &Base, coffre: &dyn Coffre, phrase: &str) -> Res<()> {
    let i = identite(phrase)?;
    coffre.ranger(CLE_COFFRE, i.to_string().expose_secret())?;
    b.regler_local(DESTINATAIRE, &i.to_public().to_string())
}

pub fn oublier_cle(coffre: &dyn Coffre) -> Res<()> {
    coffre.effacer(CLE_COFFRE)
}

/// Efface les copies faites par Train-it, et rien d'autre dans ce dossier.
pub fn effacer_copies(b: &Base) -> Res<()> {
    let dossier = dossier(b)?.ok_or_else(|| Erreur::DossierAbsent("iCloud Drive".into()))?;
    if !dossier.parent().is_some_and(Path::is_dir) {
        return Err(Erreur::DossierAbsent(dossier.display().to_string()));
    }
    if !dossier.is_dir() {
        return Ok(());
    }
    for c in copies(&dossier)? {
        std::fs::remove_file(c.fichier)?;
    }
    let originaux = dossier.join("originaux");
    if originaux.is_dir() {
        for f in std::fs::read_dir(&originaux)? {
            let f = f?.path();
            if f.extension().is_some_and(|e| e == "age") {
                std::fs::remove_file(f)?;
            }
        }
        // Reste en place s'il contient autre chose.
        let _ = std::fs::remove_dir(&originaux);
    }
    Ok(())
}

fn destinataire(b: &Base) -> Res<age::x25519::Recipient> {
    let r = b.reglage_local(DESTINATAIRE)?.ok_or(Erreur::SauvegardeInactive)?;
    age::x25519::Recipient::from_str(&r).map_err(|e| Erreur::SauvegardeIllisible(e.into()))
}

fn chiffrer(pour: &age::x25519::Recipient, contenu: &[u8]) -> Res<Vec<u8>> {
    let c = age::Encryptor::with_recipients(std::iter::once(pour as &dyn age::Recipient))
        .map_err(|e| Erreur::SauvegardeIllisible(e.to_string()))?;
    let mut sortie = Vec::with_capacity(contenu.len() + 1024);
    let mut w = c.wrap_output(&mut sortie)?;
    w.write_all(contenu)?;
    w.finish()?;
    Ok(sortie)
}

fn dechiffrer(cle: &age::x25519::Identity, chemin: &Path) -> Res<Vec<u8>> {
    let f = std::io::BufReader::new(std::fs::File::open(chemin)?);
    let d = age::Decryptor::new(f).map_err(|e| Erreur::SauvegardeIllisible(e.to_string()))?;
    let mut r = d.decrypt(std::iter::once(cle as &dyn age::Identity)).map_err(|e| match e {
        age::DecryptError::NoMatchingKeys => Erreur::PhraseInvalide,
        e => Erreur::SauvegardeIllisible(e.to_string()),
    })?;
    let mut v = Vec::new();
    r.read_to_end(&mut v).map_err(|e| Erreur::SauvegardeIllisible(e.to_string()))?;
    Ok(v)
}

fn nom_copie(jour: NaiveDate) -> String {
    format!("train-it-{jour}.db.zst.age")
}

fn jour_copie(nom: &str) -> Option<NaiveDate> {
    nom.strip_prefix("train-it-")?.strip_suffix(".db.zst.age")?.parse().ok()
}

/// La plus récente d'abord.
pub fn copies(dossier: &Path) -> Res<Vec<Copie>> {
    if !dossier.is_dir() {
        return Err(Erreur::DossierAbsent(dossier.display().to_string()));
    }
    let mut v = Vec::new();
    for f in std::fs::read_dir(dossier)? {
        let f = f?;
        let nom = f.file_name().to_string_lossy().into_owned();
        if let Some(jour) = jour_copie(&nom) {
            v.push(Copie {
                fichier: f.path().display().to_string(),
                jour: jour.to_string(),
                octets: f.metadata()?.len(),
            });
        }
    }
    v.sort_by(|a, b| b.jour.cmp(&a.jour));
    Ok(v)
}

pub fn copies_connues(b: &Base, autre_dossier: Option<&str>) -> Res<Vec<Copie>> {
    // Avec une base abîmée, les réglages sont illisibles : on cherche dans iCloud Drive.
    let d = match autre_dossier {
        Some(d) => Some(PathBuf::from(d)),
        None => dossier(b).unwrap_or_else(|_| dossier_icloud()),
    };
    match d {
        Some(d) if d.is_dir() => copies(&d),
        _ => Ok(Vec::new()),
    }
}

pub fn due(b: &Base, aujourdhui: NaiveDate) -> Res<bool> {
    if b.reglage_local(DESTINATAIRE)?.is_none() {
        return Ok(false);
    }
    let derniere = b.reglage_local(DERNIERE)?.and_then(|d| temps::lire(&d));
    Ok(derniere.is_none_or(|d| d.with_timezone(&Local).date_naive() < aujourdhui))
}

/// Copie la base et les nouveaux fichiers d'origine, puis allège les anciennes copies.
pub fn sauvegarder(b: &Base, aujourdhui: NaiveDate) -> Res<()> {
    let pour = destinataire(b)?;
    let dossier = dossier(b)?.ok_or_else(|| Erreur::DossierAbsent("iCloud Drive".into()))?;
    // Un disque débranché ne doit pas être recréé comme un simple dossier.
    if !dossier.parent().is_some_and(Path::is_dir) {
        return Err(Erreur::DossierAbsent(dossier.display().to_string()));
    }
    let provisoire = b.dossier().join("sauvegarde-en-cours.db");
    let copie = copier_base(b, &provisoire);
    let contenu = copie.and_then(|()| Ok(std::fs::read(&provisoire)?));
    let _ = std::fs::remove_file(&provisoire);
    let compresse = zstd::encode_all(contenu?.as_slice(), 6)?;
    originaux::ecrire_entier(&dossier.join(nom_copie(aujourdhui)), &chiffrer(&pour, &compresse)?)?;
    sauver_originaux(b, &pour, &dossier)?;
    alleger(&dossier)?;
    b.regler_local(DERNIERE, &temps::maintenant())
}

fn copier_base(b: &Base, vers: &Path) -> Res<()> {
    b.avec_ecriture(|db| Ok(db.backup("main", vers, None::<fn(rusqlite::backup::Progress)>)?))?;
    base::controler(&Connection::open(vers)?)
}

fn sauver_originaux(b: &Base, pour: &age::x25519::Recipient, dossier: &Path) -> Res<()> {
    let source = originaux::dossier(b);
    if !source.is_dir() {
        return Ok(());
    }
    for f in std::fs::read_dir(source)? {
        let f = f?.path();
        if f.extension().is_some() {
            continue;
        }
        let nom = f.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let cible = dossier.join("originaux").join(format!("{nom}.age"));
        if !cible.exists() {
            originaux::ecrire_entier(&cible, &chiffrer(pour, &std::fs::read(&f)?)?)?;
        }
    }
    Ok(())
}

/// Garde les 7 dernières copies, puis une par semaine sur 5 semaines, puis une par mois sur un an.
fn a_garder(jours: &[NaiveDate]) -> BTreeSet<NaiveDate> {
    let mut tries = jours.to_vec();
    tries.sort_unstable_by(|a, b| b.cmp(a));
    let mut garder: BTreeSet<_> = tries.iter().take(7).copied().collect();
    let mut semaines = BTreeSet::new();
    let mut mois = BTreeSet::new();
    for j in tries {
        let s = j.iso_week();
        if semaines.len() < 5 && semaines.insert((s.year(), s.week())) {
            garder.insert(j);
        }
        if mois.len() < 12 && mois.insert((j.year(), j.month())) {
            garder.insert(j);
        }
    }
    garder
}

fn alleger(dossier: &Path) -> Res<()> {
    let liste = copies(dossier)?;
    let jours: Vec<NaiveDate> = liste.iter().filter_map(|c| c.jour.parse().ok()).collect();
    let garder = a_garder(&jours);
    for c in liste {
        if c.jour.parse().is_ok_and(|j| !garder.contains(&j)) {
            std::fs::remove_file(c.fichier)?;
        }
    }
    Ok(())
}

/// Déchiffre une copie à côté de la base et vérifie qu'elle s'ouvre.
fn preparer(b: &Base, cle: &age::x25519::Identity, fichier: &Path) -> Res<PathBuf> {
    let contenu = zstd::decode_all(dechiffrer(cle, fichier)?.as_slice())
        .map_err(|e| Erreur::SauvegardeIllisible(e.to_string()))?;
    let cible = b.dossier().join("restauration.db");
    originaux::ecrire_entier(&cible, &contenu)?;
    let verifier = || -> Res<()> {
        let db = Connection::open_with_flags(&cible, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        base::controler(&db)?;
        if base::evolutions::version(&db)? > base::evolutions::EVOLUTIONS.len() {
            return Err(Erreur::BasePlusRecente);
        }
        db.query_row("SELECT count(*) FROM profils", [], |l| l.get::<_, i64>(0))?;
        Ok(())
    };
    verifier().inspect_err(|_| drop(std::fs::remove_file(&cible)))?;
    Ok(cible)
}

pub fn essai_du(b: &Base) -> Res<bool> {
    if b.reglage_local(DERNIERE)?.is_none() {
        return Ok(false);
    }
    let dernier = b.reglage_local(DERNIER_ESSAI)?.and_then(|d| temps::lire(&d));
    Ok(dernier.is_none_or(|d| (chrono::Utc::now() - d).num_days() >= JOURS_ENTRE_ESSAIS))
}

/// Essai de restauration : ouvre vraiment la dernière copie et un fichier d'origine, sans rien remplacer.
pub fn essayer(b: &Base, coffre: &dyn Coffre) -> Res<()> {
    let cle = coffre.lire(CLE_COFFRE)?.ok_or(Erreur::SauvegardeInactive)?;
    let cle = age::x25519::Identity::from_str(&cle).map_err(|e| Erreur::Trousseau(e.into()))?;
    let dossier = dossier(b)?.ok_or(Erreur::SauvegardeInactive)?;
    let derniere = copies(&dossier)?.into_iter().next().ok_or(Erreur::SauvegardeInactive)?;
    std::fs::remove_file(preparer(b, &cle, Path::new(&derniere.fichier))?)?;
    if let Ok(mut l) = std::fs::read_dir(dossier.join("originaux"))
        && let Some(Ok(f)) = l.next()
    {
        dechiffrer(&cle, &f.path())?;
    }
    b.regler_local(DERNIER_ESSAI, &temps::maintenant())
}

/// Remplace la base par une copie. L'ancienne base est mise de côté dans le dossier de l'app.
pub fn restaurer(b: &Base, coffre: &dyn Coffre, fichier: &Path, phrase: &str) -> Res<()> {
    let cle = identite(phrase)?;
    let nouvelle = preparer(b, &cle, fichier)?;
    if let Some(d) = fichier.parent().map(|d| d.join("originaux")).filter(|d| d.is_dir()) {
        for f in std::fs::read_dir(d)? {
            let f = f?.path();
            let Some(nom) = f.file_name().and_then(|n| n.to_str()).and_then(|n| n.strip_suffix(".age")) else {
                continue;
            };
            let cible = originaux::dossier(b).join(nom);
            if !cible.exists() {
                originaux::ecrire_entier(&cible, &dechiffrer(&cle, &f)?)?;
            }
        }
    }
    b.remplacer(&nouvelle)?;
    activer(b, coffre, phrase)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        base::{Operation, ecrire},
        coffre::Memoire,
    };
    use serde_json::json;

    fn jour(s: &str) -> NaiveDate {
        s.parse().unwrap()
    }

    fn ajouter(b: &Base, titre: &str) {
        let op: Operation = serde_json::from_value(json!({ "action": "enregistrer", "table": "seances",
            "champs": { "jour": "2027-01-04", "type": "endurance", "titre": titre, "duree_s": 60 } }))
        .unwrap();
        b.avec_ecriture(|db| ecrire(db, "test", &[op])).unwrap();
    }

    fn titres(b: &Base) -> Vec<String> {
        let l = b.lire("SELECT titre FROM seances ORDER BY titre", &[]).unwrap();
        l.iter().map(|l| l["titre"].as_str().unwrap().into()).collect()
    }

    #[test]
    fn un_mac_neuf_retrouve_tout_avec_la_phrase() {
        let (mac, cloud, neuf) =
            (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (b, coffre) = (Base::ouvrir(mac.path()).unwrap(), Memoire::default());
        let phrase = nouvelle_phrase().unwrap();
        assert_eq!(sauvegarder(&b, jour("2027-01-04")).unwrap_err().code(), "sauvegarde_inactive");
        choisir_dossier(&b, cloud.path().to_str().unwrap()).unwrap();
        activer(&b, &coffre, &phrase).unwrap();
        ajouter(&b, "Avant");
        let o = originaux::ranger(&b, "sortie.fit", b"fichier de la montre").unwrap();
        sauvegarder(&b, jour("2027-01-04")).unwrap();
        essayer(&b, &coffre).unwrap();
        assert!(!essai_du(&b).unwrap());
        ajouter(&b, "Après");

        let copie = PathBuf::from(&copies_connues(&b, None).unwrap()[0].fichier);
        let octets = std::fs::read(&copie).unwrap();
        assert!(octets.starts_with(b"age-encryption.org/v1"));
        assert!(!octets.windows(5).any(|w| w == b"Avant"));

        let n = Base::ouvrir(neuf.path()).unwrap();
        let autre = nouvelle_phrase().unwrap();
        assert_eq!(restaurer(&n, &Memoire::default(), &copie, &autre).unwrap_err().code(), "phrase_invalide");
        restaurer(&n, &Memoire::default(), &copie, &sans_accent(&phrase).to_uppercase()).unwrap();
        assert_eq!(titres(&n), ["Avant"]);
        assert_eq!(originaux::lire(&n, &o.empreinte).unwrap(), b"fichier de la montre");
        ajouter(&n, "Encore");
        assert_eq!(titres(&n).len(), 2, "la base restaurée accepte de nouvelles données");
    }

    #[test]
    fn restaurer_repare_une_base_abimee() {
        let (mac, cloud) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (coffre, phrase) = (Memoire::default(), nouvelle_phrase().unwrap());
        {
            let b = Base::ouvrir(mac.path()).unwrap();
            choisir_dossier(&b, cloud.path().to_str().unwrap()).unwrap();
            activer(&b, &coffre, &phrase).unwrap();
            ajouter(&b, "Gardée");
            sauvegarder(&b, jour("2027-01-04")).unwrap();
        }
        std::fs::write(mac.path().join("train-it.db"), vec![7u8; 9000]).unwrap();
        let b = Base::ouvrir(mac.path()).unwrap();
        let dossier = cloud.path().join("Train-it");
        let copie = copies_connues(&b, dossier.to_str()).unwrap().remove(0);
        restaurer(&b, &coffre, Path::new(&copie.fichier), &phrase).unwrap();
        assert_eq!(titres(&b), ["Gardée"]);
        let cote = std::fs::read_dir(mac.path())
            .unwrap()
            .filter_map(Result::ok)
            .any(|f| f.file_name().to_string_lossy().starts_with("avant-restauration-"));
        assert!(cote, "l'ancienne base est gardée");
    }

    #[test]
    fn une_copie_modifiee_est_refusee_sans_toucher_a_la_base() {
        let (mac, cloud) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (b, coffre, phrase) = (Base::ouvrir(mac.path()).unwrap(), Memoire::default(), nouvelle_phrase().unwrap());
        choisir_dossier(&b, cloud.path().to_str().unwrap()).unwrap();
        activer(&b, &coffre, &phrase).unwrap();
        ajouter(&b, "Ici");
        sauvegarder(&b, jour("2027-01-04")).unwrap();
        let f = PathBuf::from(&copies_connues(&b, None).unwrap()[0].fichier);
        let mut o = std::fs::read(&f).unwrap();
        let n = o.len() - 20;
        o[n] ^= 1;
        std::fs::write(&f, o).unwrap();
        assert_eq!(restaurer(&b, &coffre, &f, &phrase).unwrap_err().code(), "sauvegarde_illisible");
        assert_eq!(essayer(&b, &coffre).unwrap_err().code(), "sauvegarde_illisible");
        assert_eq!(titres(&b), ["Ici"]);
    }

    #[test]
    fn garde_des_copies_recentes_et_anciennes() {
        let jours: Vec<_> = jour("2026-01-01").iter_days().take(400).collect();
        let g = a_garder(&jours);
        assert!(jours[393..].iter().all(|j| g.contains(j)));
        assert!(g.len() <= 7 + 5 + 12, "{}", g.len());
        assert!(g.first().unwrap() < &jour("2026-04-01"));
    }

    #[test]
    fn la_cle_tiree_de_la_phrase_ne_change_jamais() {
        // Si ce test casse, les sauvegardes existantes deviennent illisibles.
        let m = bip39::Mnemonic::from_entropy_in(bip39::Language::French, &[7; 16]).unwrap();
        let phrase = m.words().collect::<Vec<_>>().join(" ");
        assert_eq!(identite(&phrase).unwrap().to_public().to_string(), include_str!("cle-temoin.txt").trim());
    }
}
