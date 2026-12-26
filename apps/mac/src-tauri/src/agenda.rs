//! Google Agenda : heures occupées seulement. L'autorisation demandée ne donne ni titre, ni lieu, ni participant.
//! La personne crée son propre projet Google (docs/google-agenda.md) ; ses clés restent dans le trousseau.

use crate::{
    base::{self, Base, Operation},
    coffre::Coffre,
    erreur::{Erreur, Res},
    synchro::{self, Connecteur, Panne},
    temps,
};
use base64::{Engine, prelude::BASE64_URL_SAFE_NO_PAD};
use chrono::{DateTime, Duration, NaiveTime, Utc};
use reqwest::{StatusCode, blocking::Client};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeSet, HashMap},
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    sync::{
        Arc, Mutex, MutexGuard,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration as Delai, Instant},
};
use url::Url;

pub const SERVICE: &str = "google_agenda";
const CLE_COFFRE: &str = "google_agenda";
const PORTEE: &str = "https://www.googleapis.com/auth/calendar.freebusy";
/// Deux mois suffisent au planning.
const JOURS_LUS: i64 = 56;
const ATTENTE_NAVIGATEUR: Delai = Delai::from_secs(300);
const RETOUR: &str = "/retour";

pub struct Google {
    autorisation: String,
    jeton: String,
    revocation: String,
    occupation: String,
    ouvrir: fn(&str) -> Res<()>,
}

impl Google {
    fn officiel() -> Self {
        Self {
            autorisation: "https://accounts.google.com/o/oauth2/v2/auth".into(),
            jeton: "https://oauth2.googleapis.com/token".into(),
            revocation: "https://oauth2.googleapis.com/revoke".into(),
            occupation: "https://www.googleapis.com/calendar/v3/freeBusy".into(),
            ouvrir: ouvrir_navigateur,
        }
    }

    pub fn choisir() -> Self {
        // --faux-google <adresse> : parcours automatisé. Absent de l'app installée.
        #[cfg(debug_assertions)]
        if let Some(a) = crate::argument("--faux-google") {
            return Self::faux(&a);
        }
        Self::officiel()
    }

    /// Le faux service accepte tout de suite : une simple lecture remplace le navigateur.
    #[cfg(debug_assertions)]
    fn faux(a: &str) -> Self {
        Self {
            autorisation: format!("{a}/autorisation"),
            jeton: format!("{a}/jeton"),
            revocation: format!("{a}/revocation"),
            occupation: format!("{a}/occupation"),
            ouvrir: |url| {
                let url = url.to_string();
                std::thread::spawn(move || reqwest::blocking::get(url));
                Ok(())
            },
        }
    }
}

pub fn ouvrir_navigateur(url: &str) -> Res<()> {
    let programme = if cfg!(target_os = "macos") { "/usr/bin/open" } else { "xdg-open" };
    let s = std::process::Command::new(programme).arg(url).status()?;
    if s.success() { Ok(()) } else { Err(Erreur::ServiceInjoignable("le navigateur ne s'ouvre pas".into())) }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Identifiants {
    client_id: String,
    client_secret: String,
    /// En plus de l'agenda principal.
    agendas: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct Secrets {
    #[serde(flatten)]
    identifiants: Identifiants,
    jeton_long: String,
}

struct Acces {
    jeton: String,
    fin: Instant,
}

pub struct Agenda {
    coffre: Arc<dyn Coffre>,
    google: Google,
    acces: Mutex<Option<Acces>>,
    /// Une lecture et une déconnexion ne se croisent pas : des heures effacées reviendraient.
    travail: Mutex<()>,
    essai: AtomicU64,
}

fn verrou<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn client() -> Result<Client, reqwest::Error> {
    Client::builder().timeout(Delai::from_secs(20)).build()
}

fn injoignable(e: reqwest::Error) -> Erreur {
    // Sans l'adresse : elle peut contenir un code d'autorisation.
    Erreur::ServiceInjoignable(e.without_url().to_string())
}

fn alea() -> Res<String> {
    let mut o = [0u8; 32];
    getrandom::fill(&mut o).map_err(|e| Erreur::Fichier(std::io::Error::other(e.to_string())))?;
    Ok(BASE64_URL_SAFE_NO_PAD.encode(o))
}

#[derive(Deserialize)]
struct Jetons {
    access_token: String,
    expires_in: u64,
    refresh_token: Option<String>,
    #[serde(default)]
    scope: String,
}

impl Agenda {
    pub fn nouveau(coffre: Arc<dyn Coffre>, google: Google) -> Self {
        Self { coffre, google, acces: Mutex::new(None), travail: Mutex::new(()), essai: AtomicU64::new(0) }
    }

    fn secrets(&self) -> Res<Option<Secrets>> {
        // Une entrée illisible se remplace en se reconnectant.
        Ok(self.coffre.lire(CLE_COFFRE)?.and_then(|s| serde_json::from_str(&s).ok()))
    }

    pub fn abandonner(&self) {
        self.essai.fetch_add(1, Ordering::SeqCst);
    }

    /// Autorisation d'une app installée : navigateur du Mac, retour sur 127.0.0.1, preuve PKCE.
    pub fn connecter(&self, base: &Base, nouveaux: Option<Identifiants>) -> Res<()> {
        let mut i = match nouveaux {
            Some(i) => i,
            None => self.secrets()?.ok_or(Erreur::IdentifiantsRefuses("absents".into()))?.identifiants,
        };
        i.client_id = i.client_id.trim().into();
        i.client_secret = i.client_secret.trim().into();
        i.agendas = i.agendas.iter().map(|a| a.trim().to_string()).filter(|a| !a.is_empty()).collect();
        if !i.client_id.ends_with(".apps.googleusercontent.com") {
            return Err(Erreur::IdentifiantsRefuses("format".into()));
        }

        let essai = self.essai.fetch_add(1, Ordering::SeqCst) + 1;
        let ecoute = TcpListener::bind("127.0.0.1:0")?;
        let retour = format!("http://127.0.0.1:{}{RETOUR}", ecoute.local_addr()?.port());
        let (etat, preuve) = (alea()?, alea()?);
        let defi = BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(preuve.as_bytes()));
        let adresse = Url::parse_with_params(
            &self.google.autorisation,
            [
                ("client_id", i.client_id.as_str()),
                ("redirect_uri", &retour),
                ("response_type", "code"),
                ("scope", PORTEE),
                ("state", &etat),
                ("code_challenge", &defi),
                ("code_challenge_method", "S256"),
                ("access_type", "offline"),
                ("prompt", "consent"),
            ],
        )
        .map_err(|e| Erreur::ServiceInjoignable(e.to_string()))?;
        (self.google.ouvrir)(adresse.as_str())?;
        let code = attendre_code(&ecoute, &etat, ATTENTE_NAVIGATEUR, || self.essai.load(Ordering::SeqCst) == essai)?;

        let r = client()
            .map_err(injoignable)?
            .post(&self.google.jeton)
            .form(&[
                ("client_id", i.client_id.as_str()),
                ("client_secret", &i.client_secret),
                ("code", &code),
                ("code_verifier", &preuve),
                ("grant_type", "authorization_code"),
                ("redirect_uri", &retour),
            ])
            .send()
            .map_err(injoignable)?;
        if r.status().is_client_error() {
            return Err(Erreur::IdentifiantsRefuses(raison(r)));
        }
        let j: Jetons = r.error_for_status().and_then(|r| r.json()).map_err(injoignable)?;
        if !j.scope.split(' ').any(|p| p == PORTEE) {
            return Err(Erreur::AutorisationRefusee("heures occupées non autorisées".into()));
        }
        let jeton_long = j.refresh_token.ok_or(Erreur::AutorisationRefusee("jeton durable absent".into()))?;

        let _travail = verrou(&self.travail);
        let s = serde_json::to_string(&Secrets { identifiants: i, jeton_long }).map_err(std::io::Error::other)?;
        self.coffre.ranger(CLE_COFFRE, &s)?;
        *verrou(&self.acces) = Some(acces(j.access_token, j.expires_in));
        synchro::autoriser(base, SERVICE)
    }

    /// Efface les clés et les heures de l'app, puis prévient Google. Rend faux si Google n'a pas répondu.
    pub fn deconnecter(&self, base: &Base) -> Res<bool> {
        self.abandonner();
        let _travail = verrou(&self.travail);
        let secrets = self.secrets()?;
        self.coffre.effacer(CLE_COFFRE)?;
        *verrou(&self.acces) = None;
        base.avec_ecriture(|db| {
            let t = db.transaction()?;
            t.execute("DELETE FROM connexions WHERE service = ?", [SERVICE])?;
            t.execute("DELETE FROM creneaux_occupes", [])?;
            t.execute("DELETE FROM historique WHERE nom_table = 'creneaux_occupes'", [])?;
            Ok(t.commit()?)
        })?;
        let Some(s) = secrets else { return Ok(true) };
        let r = client().and_then(|c| c.post(&self.google.revocation).form(&[("token", &s.jeton_long)]).send());
        // 400 : l'accès était déjà retiré.
        Ok(r.is_ok_and(|r| r.status().is_success() || r.status() == StatusCode::BAD_REQUEST))
    }

    fn jeton(&self, http: &Client) -> Result<(String, Vec<String>), Panne> {
        let s = self.secrets().map_err(|e| Panne::Passagere(e.to_string()))?.ok_or(Panne::Autorisation)?;
        let agendas = s.identifiants.agendas;
        if let Some(a) = verrou(&self.acces).as_ref().filter(|a| a.fin > Instant::now()) {
            return Ok((a.jeton.clone(), agendas));
        }
        let r = http
            .post(&self.google.jeton)
            .form(&[
                ("client_id", s.identifiants.client_id.as_str()),
                ("client_secret", &s.identifiants.client_secret),
                ("refresh_token", &s.jeton_long),
                ("grant_type", "refresh_token"),
            ])
            .send()
            .map_err(coupure)?;
        match r.status() {
            StatusCode::BAD_REQUEST | StatusCode::UNAUTHORIZED => return Err(Panne::Autorisation),
            c if !c.is_success() => return Err(coupure_http(c)),
            _ => {}
        }
        let j: Jetons = r.json().map_err(inattendu)?;
        *verrou(&self.acces) = Some(acces(j.access_token.clone(), j.expires_in));
        Ok((j.access_token, agendas))
    }

    fn occupations(&self, de: DateTime<Utc>, a: DateTime<Utc>) -> Result<BTreeSet<(String, String)>, Panne> {
        let http = client().map_err(coupure)?;
        let mut deja = false;
        let r = loop {
            let (jeton, agendas) = self.jeton(&http)?;
            let ids: Vec<Value> = std::iter::once("primary")
                .chain(agendas.iter().map(String::as_str))
                .map(|id| json!({ "id": id }))
                .collect();
            let r = http
                .post(&self.google.occupation)
                .bearer_auth(jeton)
                .json(&json!({ "timeMin": temps::iso(de), "timeMax": temps::iso(a), "items": ids }))
                .send()
                .map_err(coupure)?;
            // Un jeton court peut être retiré avant sa fin : un seul nouvel essai avec un jeton neuf.
            if r.status() == StatusCode::UNAUTHORIZED {
                *verrou(&self.acces) = None;
                if deja {
                    return Err(Panne::Autorisation);
                }
                deja = true;
                continue;
            }
            break r;
        };
        match r.status() {
            StatusCode::FORBIDDEN => {
                return Err(match raison(r).as_str() {
                    "accessNotConfigured" | "SERVICE_DISABLED" => {
                        Panne::Format("L'API Google Calendar n'est pas activée dans ton projet Google.".into())
                    }
                    "rateLimitExceeded" | "userRateLimitExceeded" | "quotaExceeded" => {
                        Panne::Passagere("Google demande d'attendre un peu.".into())
                    }
                    _ => Panne::Autorisation,
                });
            }
            c if c.is_server_error() || c == StatusCode::TOO_MANY_REQUESTS => return Err(coupure_http(c)),
            c if !c.is_success() => return Err(Panne::Format(format!("Google a refusé la demande ({}).", c.as_u16()))),
            _ => {}
        }
        lire_occupations(r.json().map_err(inattendu)?)
    }
}

impl Connecteur for Agenda {
    fn service(&self) -> &'static str {
        SERVICE
    }

    fn synchroniser(&self, base: &Base, _: Option<DateTime<Utc>>) -> Result<(), Panne> {
        let _travail = verrou(&self.travail);
        // Bornes à minuit : Google coupe les plages aux bornes, une borne mobile en créerait de nouvelles à chaque fois.
        let de = Utc::now().date_naive().and_time(NaiveTime::MIN).and_utc() - Duration::days(1);
        let a = de + Duration::days(JOURS_LUS);
        let lues = self.occupations(de, a)?;
        ranger(base, de, a, &lues).map_err(|e| Panne::Passagere(e.to_string()))
    }
}

fn acces(jeton: String, dure_s: u64) -> Acces {
    Acces { jeton, fin: Instant::now() + Delai::from_secs(dure_s.saturating_sub(60)) }
}

fn coupure(_: reqwest::Error) -> Panne {
    Panne::Passagere("Google Agenda ne répond pas.".into())
}
fn coupure_http(c: StatusCode) -> Panne {
    Panne::Passagere(format!("Google Agenda ne répond pas ({}).", c.as_u16()))
}
fn inattendu(_: reqwest::Error) -> Panne {
    Panne::Format("Google a répondu autrement que prévu.".into())
}

/// Google donne sa raison sous deux formes : `{error: "..."}` pour les jetons, un objet pour l'agenda.
fn raison(r: reqwest::blocking::Response) -> String {
    let v: Value = r.json().unwrap_or_default();
    let e = &v["error"];
    e.as_str()
        .or_else(|| e["errors"][0]["reason"].as_str())
        .or_else(|| e["status"].as_str())
        .unwrap_or("inconnue")
        .into()
}

#[derive(Deserialize)]
struct Reponse {
    calendars: HashMap<String, UnAgenda>,
}
#[derive(Deserialize)]
struct UnAgenda {
    #[serde(default)]
    errors: Vec<Value>,
    #[serde(default)]
    busy: Vec<Plage>,
}
#[derive(Deserialize)]
struct Plage {
    start: String,
    end: String,
}

/// Un agenda illisible arrête tout : le croire vide libérerait des heures de travail.
fn lire_occupations(r: Reponse) -> Result<BTreeSet<(String, String)>, Panne> {
    let mut l = BTreeSet::new();
    for (id, a) in r.calendars {
        if let Some(e) = a.errors.first() {
            return Err(if e["reason"] == "notFound" {
                Panne::Format(format!("L'agenda {id} est introuvable. Vérifie son identifiant."))
            } else {
                Panne::Passagere(format!("L'agenda {id} n'a pas pu être lu."))
            });
        }
        for p in a.busy {
            let (Some(d), Some(f)) = (temps::lire(&p.start), temps::lire(&p.end)) else {
                return Err(Panne::Format("Google a donné une heure illisible.".into()));
            };
            if f > d {
                l.insert((temps::iso(d), temps::iso(f)));
            }
        }
    }
    Ok(l)
}

/// N'écrit que les différences.
fn ranger(b: &Base, de: DateTime<Utc>, a: DateTime<Utc>, lues: &BTreeSet<(String, String)>) -> Res<()> {
    let connues = b.lire(
        "SELECT id, debut_utc, fin_utc, supprime_le IS NULL AS presente FROM creneaux_occupes
         WHERE fin_utc > ? AND debut_utc < ?",
        &[temps::iso(de).into(), temps::iso(a).into()],
    )?;
    let table = || "creneaux_occupes".to_string();
    let texte = |l: &Map<String, Value>, c: &str| l[c].as_str().unwrap_or_default().to_string();
    let mut nouvelles = lues.clone();
    let mut operations = Vec::new();
    for l in &connues {
        let (id, presente) = (texte(l, "id"), l["presente"] == 1);
        match (nouvelles.remove(&(texte(l, "debut_utc"), texte(l, "fin_utc"))), presente) {
            (true, false) => operations.push(Operation::Retablir { table: table(), id }),
            (false, true) => operations.push(Operation::Supprimer { table: table(), id }),
            _ => {}
        }
    }
    operations.extend(nouvelles.into_iter().map(|(debut, fin)| Operation::Enregistrer {
        table: table(),
        id: None,
        champs: Map::from_iter([
            ("cle".into(), format!("{debut}/{fin}").into()),
            ("debut_utc".into(), debut.into()),
            ("fin_utc".into(), fin.into()),
        ]),
    }));
    if !operations.is_empty() {
        b.avec_ecriture(|db| base::ecrire(db, SERVICE, &operations))?;
    }
    Ok(())
}

/// Attend le retour du navigateur. Une demande sans le bon `state` est ignorée.
fn attendre_code(e: &TcpListener, etat: &str, delai: Delai, continuer: impl Fn() -> bool) -> Res<String> {
    e.set_nonblocking(true)?;
    let fin = Instant::now() + delai;
    while Instant::now() < fin {
        if !continuer() {
            return Err(Erreur::ConnexionAbandonnee);
        }
        let Ok((mut flux, _)) = e.accept() else {
            std::thread::sleep(Delai::from_millis(100));
            continue;
        };
        let Some(q) = lire_retour(&mut flux) else {
            repondre(&mut flux, "404 Not Found", "Page inconnue.");
            continue;
        };
        if q.get("state").map(String::as_str) != Some(etat) {
            repondre(&mut flux, "400 Bad Request", "Cette réponse ne vient pas de la demande en cours.");
            continue;
        }
        if let Some(code) = q.get("code") {
            repondre(&mut flux, "200 OK", "C'est fait. Tu peux fermer cette page et revenir dans Train-it.");
            return Ok(code.clone());
        }
        repondre(&mut flux, "200 OK", "L'accès n'a pas été donné. Tu peux fermer cette page.");
        return Err(Erreur::AutorisationRefusee(q.get("error").cloned().unwrap_or_default()));
    }
    Err(Erreur::ConnexionExpiree)
}

fn lire_retour(flux: &mut TcpStream) -> Option<HashMap<String, String>> {
    flux.set_nonblocking(false).ok()?;
    flux.set_read_timeout(Some(Delai::from_secs(2))).ok()?;
    let (mut recu, mut o) = (Vec::new(), [0u8; 2048]);
    while !recu.windows(4).any(|f| f == b"\r\n\r\n") {
        match flux.read(&mut o) {
            Ok(n) if n > 0 && recu.len() < 16_384 => recu.extend_from_slice(&o[..n]),
            _ => return None,
        }
    }
    let texte = String::from_utf8_lossy(&recu);
    let chemin = texte.strip_prefix("GET ")?.split(' ').next()?;
    let u = Url::parse(&format!("http://127.0.0.1{chemin}")).ok()?;
    (u.path() == RETOUR).then(|| u.query_pairs().into_owned().collect())
}

fn repondre(flux: &mut TcpStream, statut: &str, texte: &str) {
    let page = format!(
        "<!doctype html><html lang=\"fr\"><meta charset=\"utf-8\"><title>Train-it</title><p>{texte}</p></html>"
    );
    let _ = write!(
        flux,
        "HTTP/1.1 {statut}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{page}",
        page.len()
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{coffre::Memoire, synchro::Raison};
    use std::sync::mpsc;

    type Echange = (u16, String);
    /// Faux service : rend les réponses prévues dans l'ordre et garde ce qu'il a reçu.
    fn faux_google(reponses: Vec<Echange>) -> (String, mpsc::Receiver<String>) {
        let e = TcpListener::bind("127.0.0.1:0").unwrap();
        let adresse = format!("http://{}", e.local_addr().unwrap());
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            for (statut, corps) in reponses {
                let (mut f, _) = e.accept().unwrap();
                let (mut recu, mut o) = (Vec::new(), [0u8; 4096]);
                loop {
                    let n = f.read(&mut o).unwrap();
                    recu.extend_from_slice(&o[..n]);
                    let t = String::from_utf8_lossy(&recu).to_string();
                    let Some((tete, corps)) = t.split_once("\r\n\r\n") else { continue };
                    let attendu = tete
                        .lines()
                        .find_map(|l| l.to_lowercase().strip_prefix("content-length: ").and_then(|v| v.parse().ok()))
                        .unwrap_or(0);
                    if corps.len() >= attendu {
                        tx.send(t).unwrap();
                        break;
                    }
                }
                write!(f, "HTTP/1.1 {statut} x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{corps}", corps.len())
                    .unwrap();
            }
        });
        (adresse, rx)
    }

    fn jetons(portee: &str) -> Echange {
        (
            200,
            json!({ "access_token": "court", "expires_in": 3600, "refresh_token": "long", "scope": portee })
                .to_string(),
        )
    }
    fn occupe(plages: &[(String, String)]) -> Echange {
        let l: Vec<Value> = plages.iter().map(|(d, f)| json!({ "start": d, "end": f })).collect();
        (200, json!({ "calendars": { "primary": { "busy": l } } }).to_string())
    }
    fn plage(jour: i64, heure: i64) -> (String, String) {
        let d =
            Utc::now().date_naive().and_time(NaiveTime::MIN).and_utc() + Duration::days(jour) + Duration::hours(heure);
        // Google rend des secondes entières ; la base garde les millisecondes.
        (d.to_rfc3339(), (d + Duration::hours(1)).to_rfc3339())
    }
    fn identifiants() -> Identifiants {
        Identifiants {
            client_id: " fictif.apps.googleusercontent.com ".into(),
            client_secret: "secret-fictif".into(),
            agendas: vec!["  ".into()],
        }
    }

    struct Essai {
        _d: tempfile::TempDir,
        base: Base,
        coffre: Arc<Memoire>,
        agenda: Arc<Agenda>,
        recu: mpsc::Receiver<String>,
    }
    /// Le navigateur est remplacé par un fil qui suit l'adresse et répond au retour local.
    fn essai(reponses: Vec<Echange>) -> Essai {
        let (adresse, recu) = faux_google(reponses);
        let mut google = Google::faux(&adresse);
        google.ouvrir = |url| {
            let q: HashMap<String, String> = Url::parse(url).unwrap().query_pairs().into_owned().collect();
            std::thread::spawn(move || {
                let appeler =
                    |s: &str| reqwest::blocking::get(format!("{}?state={s}&code=un%2Fcode", q["redirect_uri"]));
                assert_eq!(appeler("intrus").unwrap().status(), 400);
                assert_eq!(appeler(&q["state"]).unwrap().status(), 200);
            });
            Ok(())
        };
        let d = tempfile::tempdir().unwrap();
        let coffre = Arc::new(Memoire::default());
        Essai {
            base: Base::ouvrir(d.path()).unwrap(),
            _d: d,
            agenda: Arc::new(Agenda::nouveau(coffre.clone(), google)),
            coffre,
            recu,
        }
    }
    impl Essai {
        fn passer(&self) -> synchro::Connexion {
            let k: [Arc<dyn Connecteur>; 1] = [self.agenda.clone()];
            synchro::passer(&self.base, &k, Utc::now(), Raison::Demande).unwrap();
            synchro::lire(&self.base, SERVICE).unwrap().unwrap()
        }
        fn presents(&self) -> usize {
            self.base.lire("SELECT id FROM creneaux_occupes WHERE supprime_le IS NULL", &[]).unwrap().len()
        }
    }

    #[test]
    fn connexion_lecture_et_deconnexion() {
        let (a, b, c) = (plage(1, 8), plage(1, 14), plage(2, 8));
        let e = essai(vec![
            jetons(PORTEE),
            occupe(&[a.clone(), b.clone()]),
            occupe(&[a.clone(), b.clone()]),
            occupe(&[a.clone(), c]),
            occupe(&[a, b]),
            (200, "{}".into()),
        ]);
        e.agenda.connecter(&e.base, Some(identifiants())).unwrap();
        let echange = e.recu.recv().unwrap();
        assert!(echange.contains("code=un%2Fcode") && echange.contains("code_verifier="), "{echange}");
        assert!(echange.contains("client_id=fictif.apps.googleusercontent.com&"), "espaces retirés");

        assert_eq!(e.passer().etat, "active");
        let demande = e.recu.recv().unwrap();
        assert!(demande.to_lowercase().contains("authorization: bearer court"));
        assert!(demande.contains(r#""items":[{"id":"primary"}]"#), "{demande}");
        assert_eq!(e.presents(), 2);

        let lignes =
            || e.base.lire("SELECT n FROM historique WHERE nom_table = 'creneaux_occupes'", &[]).unwrap().len();
        let avant = lignes();
        e.passer();
        assert_eq!(lignes(), avant, "rien de changé, rien d'écrit");
        e.passer();
        assert_eq!(e.presents(), 2, "une plage retirée, une ajoutée");
        e.passer();
        assert_eq!(e.presents(), 2, "la plage retirée revient sans doublon");

        assert!(e.agenda.deconnecter(&e.base).unwrap());
        assert_eq!((e.presents(), lignes()), (0, 0));
        assert_eq!(e.coffre.lire(CLE_COFFRE).unwrap(), None);
        assert!(synchro::lire(&e.base, SERVICE).unwrap().is_none());
    }

    #[test]
    fn un_acces_retire_demande_de_se_reconnecter_et_garde_les_heures() {
        let refus = || (401, "{}".to_string());
        let e = essai(vec![
            jetons(PORTEE),
            occupe(&[plage(1, 8)]),
            refus(),
            (400, json!({ "error": "invalid_grant" }).to_string()),
            jetons(PORTEE),
        ]);
        e.agenda.connecter(&e.base, Some(identifiants())).unwrap();
        e.passer();
        assert_eq!(e.passer().etat, "autorisation_expiree");
        assert_eq!(e.presents(), 1);
        e.agenda.connecter(&e.base, None).unwrap();
        assert_eq!(synchro::lire(&e.base, SERVICE).unwrap().unwrap().etat, "active");
    }

    #[test]
    fn un_agenda_illisible_ne_libere_pas_ses_heures() {
        let e = essai(vec![
            jetons(PORTEE),
            occupe(&[plage(1, 8)]),
            (
                200,
                json!({ "calendars": { "primary": { "busy": [] }, "x": { "errors": [{ "reason": "notFound" }] } } })
                    .to_string(),
            ),
            (403, json!({ "error": { "errors": [{ "reason": "accessNotConfigured" }] } }).to_string()),
            (503, String::new()),
        ]);
        e.agenda.connecter(&e.base, Some(identifiants())).unwrap();
        e.passer();
        assert!(e.passer().message.unwrap().contains("L'agenda x est introuvable"));
        assert!(e.passer().message.unwrap().contains("n'est pas activée"));
        assert!(e.passer().message.unwrap().contains("503"));
        assert_eq!(e.presents(), 1);
    }

    #[test]
    fn rien_n_est_garde_si_la_connexion_echoue() {
        let e = essai(vec![
            jetons("https://www.googleapis.com/auth/autre"),
            (401, json!({ "error": "invalid_client" }).to_string()),
        ]);
        let code = |i| e.agenda.connecter(&e.base, i).unwrap_err().code();
        assert_eq!(code(None), "identifiants_refuses");
        assert_eq!(code(Some(Identifiants { client_id: "autre".into(), ..identifiants() })), "identifiants_refuses");
        assert_eq!(code(Some(identifiants())), "autorisation_refusee");
        assert_eq!(code(Some(identifiants())), "identifiants_refuses");
        assert_eq!(e.coffre.lire(CLE_COFFRE).unwrap(), None);
        assert!(synchro::lire(&e.base, SERVICE).unwrap().is_none());
    }

    #[test]
    fn l_attente_s_arrete_sur_demande_refus_ou_delai() {
        let e = TcpListener::bind("127.0.0.1:0").unwrap();
        let code = |d, c: bool| attendre_code(&e, "s", Delai::from_millis(d), || c).unwrap_err().code();
        assert_eq!(code(5_000, false), "connexion_abandonnee");
        assert_eq!(code(150, true), "connexion_expiree");
        let a = format!("http://{}{RETOUR}?state=s&error=access_denied", e.local_addr().unwrap());
        std::thread::spawn(move || reqwest::blocking::get(a));
        assert_eq!(code(5_000, true), "autorisation_refusee");
    }
}
