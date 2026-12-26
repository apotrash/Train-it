//! Reprendre toutes ses données dans des fichiers ordinaires, ou tout effacer.

use crate::{
    agenda::Agenda,
    base::{Base, TABLES},
    coffre::Coffre,
    erreur::{Erreur, Res},
    ia, originaux, sauvegarde,
};
use chrono::{DateTime, Local};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

pub fn telechargements() -> Res<PathBuf> {
    let maison = std::env::var_os("HOME").ok_or_else(|| Erreur::DossierAbsent("Téléchargements".into()))?;
    Ok(PathBuf::from(maison).join("Downloads"))
}

/// Écrit `donnees.json` et les fichiers d'origine sous leur nom. Rien n'y est chiffré, aucune clé n'y figure.
pub fn exporter(b: &Base, vers: &Path, le: DateTime<Local>) -> Res<PathBuf> {
    let cible = vers.join(le.format("Train-it %Y-%m-%d %Hh%Mm%S").to_string());
    // Le nom définitif n'apparaît qu'une fois l'export complet.
    let provisoire = cible.with_extension("en-cours");
    let ecrire = || -> Res<()> {
        let mut tout = Map::new();
        for t in TABLES {
            let l = b.lire(&format!("SELECT * FROM {t} WHERE supprime_le IS NULL"), &[])?;
            tout.insert((*t).into(), l.into_iter().map(Value::Object).collect());
        }
        let l = b.lire("SELECT * FROM indicateurs", &[])?;
        tout.insert("indicateurs".into(), l.into_iter().map(Value::Object).collect());
        let texte = serde_json::to_vec_pretty(&tout).map_err(|e| Erreur::DemandeRefusee(e.to_string()))?;
        originaux::ecrire_entier(&provisoire.join("donnees.json"), &texte)?;
        for o in b.lire("SELECT empreinte, nom FROM originaux", &[])? {
            let (Some(empreinte), Some(nom)) = (o["empreinte"].as_str(), o["nom"].as_str()) else { continue };
            let nom = format!("{}-{}", empreinte.get(..8).unwrap_or(empreinte), nom_sur(nom));
            originaux::ecrire_entier(&provisoire.join("originaux").join(nom), &originaux::lire(b, empreinte)?)?;
        }
        Ok(std::fs::rename(&provisoire, &cible)?)
    };
    ecrire().inspect_err(|_| drop(std::fs::remove_dir_all(&provisoire)))?;
    Ok(cible)
}

/// Un fichier déjà présent n'est jamais remplacé : le nom reçoit un numéro.
pub fn exporter_gpx(b: &Base, vers: &Path, empreinte: &str, nom: &str) -> Res<PathBuf> {
    let contenu = originaux::lire(b, empreinte)?;
    let nom = nom_sur(nom.trim());
    // Un point en tête cacherait le fichier dans le Finder.
    let nom = Some(nom.trim_start_matches('.')).filter(|n| !n.is_empty()).unwrap_or("trace");
    let cible = (1..)
        .map(|n| vers.join(if n == 1 { format!("{nom}.gpx") } else { format!("{nom} {n}.gpx") }))
        .find(|c| !c.exists())
        .ok_or_else(|| Erreur::DemandeRefusee("nom déjà pris".into()))?;
    originaux::ecrire_entier(&cible, &contenu)?;
    Ok(cible)
}

/// Le nom vient d'un fichier reçu : il ne doit pas pouvoir désigner un autre dossier.
fn nom_sur(nom: &str) -> String {
    nom.chars()
        .rev()
        .take(80)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .map(|c| if c.is_control() || "/\\:".contains(c) { '_' } else { c })
        .collect()
}

/// Efface la base, les fichiers et les clés, et les sauvegardes si demandé. Rend faux si Google n'a pas pu être prévenu.
/// La base part en dernier : après un échec, la demande peut être refaite.
pub fn supprimer(b: &Base, coffre: &dyn Coffre, agenda: &Agenda, sauvegardes: bool) -> Res<bool> {
    if sauvegardes {
        sauvegarde::effacer_copies(b)?;
    }
    let prevenu = agenda.deconnecter(b)?;
    ia::oublier_cle(coffre)?;
    sauvegarde::oublier_cle(coffre)?;
    b.vider()?;
    Ok(prevenu)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        agenda::Google,
        base::{Operation, ecrire},
        coffre::Memoire,
    };
    use serde_json::json;
    use std::sync::Arc;

    fn remplie(d: &Path) -> Base {
        let b = Base::ouvrir(d).unwrap();
        let op: Vec<Operation> = serde_json::from_value(json!([{ "action": "enregistrer", "table": "seances",
            "champs": { "jour": "2027-01-04", "type": "endurance", "titre": "Fictive", "duree_s": 60 } }]))
        .unwrap();
        b.avec_ecriture(|db| ecrire(db, "test", &op)).unwrap();
        originaux::ranger(&b, "../../sortie.fit", b"fichier fictif").unwrap();
        b
    }

    fn noms(d: &Path) -> Vec<String> {
        let mut v: Vec<_> =
            std::fs::read_dir(d).unwrap().map(|f| f.unwrap().file_name().to_string_lossy().into_owned()).collect();
        v.sort();
        v
    }

    #[test]
    fn l_export_contient_les_donnees_et_les_fichiers_sous_leur_nom() {
        let (d, vers) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let b = remplie(d.path());
        let e = exporter(&b, vers.path(), Local::now()).unwrap();
        let j: Value = serde_json::from_slice(&std::fs::read(e.join("donnees.json")).unwrap()).unwrap();
        assert_eq!(j["seances"][0]["titre"], "Fictive");
        assert!(j.get("reglages_locaux").is_none());
        let fichiers = noms(&e.join("originaux"));
        assert_eq!(fichiers.len(), 1);
        assert!(fichiers[0].ends_with("-.._.._sortie.fit"), "{fichiers:?}");
        assert_eq!(std::fs::read(e.join("originaux").join(&fichiers[0])).unwrap(), b"fichier fictif");
        assert_eq!(noms(vers.path()).len(), 1);
    }

    #[test]
    fn une_trace_exportee_ne_remplace_rien() {
        let (d, vers) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let b = Base::ouvrir(d.path()).unwrap();
        let o = originaux::ranger(&b, "x.gpx", b"<gpx/>").unwrap();
        for _ in 0..2 {
            exporter_gpx(&b, vers.path(), &o.empreinte, "../Boucle / 10 km").unwrap();
        }
        exporter_gpx(&b, vers.path(), &o.empreinte, " ").unwrap();
        assert_eq!(noms(vers.path()), ["_Boucle _ 10 km 2.gpx", "_Boucle _ 10 km.gpx", "trace.gpx"]);
    }

    #[test]
    fn un_export_incomplet_ne_reste_pas() {
        let (d, vers) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let b = remplie(d.path());
        std::fs::remove_dir_all(originaux::dossier(&b)).unwrap();
        assert_eq!(exporter(&b, vers.path(), Local::now()).unwrap_err().code(), "introuvable");
        assert!(noms(vers.path()).is_empty());
    }

    #[test]
    fn supprimer_efface_tout_sauf_les_fichiers_des_autres() {
        let (d, cloud) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let b = remplie(d.path());
        let coffre = Arc::new(Memoire::default());
        let agenda = Agenda::nouveau(coffre.clone(), Google::choisir());
        sauvegarde::choisir_dossier(&b, cloud.path().to_str().unwrap()).unwrap();
        sauvegarde::activer(&b, coffre.as_ref(), &sauvegarde::nouvelle_phrase().unwrap()).unwrap();
        sauvegarde::sauvegarder(&b, "2027-01-04".parse().unwrap()).unwrap();
        let copies = cloud.path().join("Train-it");
        std::fs::write(copies.join("note.txt"), "à garder").unwrap();
        std::fs::write(d.path().join("avant-restauration-1.db"), "ancienne").unwrap();

        assert!(supprimer(&b, coffre.as_ref(), &agenda, false).unwrap());
        assert_eq!(noms(&copies).len(), 3, "les sauvegardes restent si rien n'est demandé");
        assert!(b.lire("SELECT id FROM seances", &[]).unwrap().is_empty());
        assert!(!originaux::dossier(&b).exists());
        assert!(!d.path().join("avant-restauration-1.db").exists());
        assert!(!sauvegarde::etat(&b).unwrap().active);
        assert_eq!(coffre.lire("sauvegarde").unwrap(), None);

        sauvegarde::choisir_dossier(&b, cloud.path().to_str().unwrap()).unwrap();
        supprimer(&b, coffre.as_ref(), &agenda, true).unwrap();
        assert_eq!(noms(&copies), ["note.txt"]);

        sauvegarde::choisir_dossier(&b, cloud.path().to_str().unwrap()).unwrap();
        drop(cloud);
        let e = supprimer(&b, coffre.as_ref(), &agenda, true).unwrap_err();
        assert_eq!(e.code(), "dossier_absent", "un disque débranché se dit, au lieu de croire tout effacé");
    }
}
