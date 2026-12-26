//! Itinéraires calculés sur ce Mac par BRouter, avec les chemins d'OpenStreetMap.
//! Le moteur et les zones se téléchargent à la demande de la personne : rien ne part sans son geste.
//! Le calcul lui-même n'utilise pas le réseau. Seules les altitudes et la recherche d'un lieu interrogent l'IGN.

use crate::{
    base::Base,
    erreur::{Erreur, Res},
};
use chrono::{DateTime, Utc};
use reqwest::{Client, RequestBuilder, StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    io::Write,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use url::Url;

pub const DOSSIER: &str = "itineraires";
const VERSION_MOTEUR: &str = "brouter-1.7.11";
/// Côté d'une zone, en degrés. Fixé par BRouter.
const COTE: i32 = 5;
const ETAPES_MAX: usize = 200;
/// L'altimétrie de l'IGN en accepte 5 000 par demande ; des demandes plus courtes répondent plus vite.
const ALTITUDES_PAR_DEMANDE: usize = 2000;
const ALTITUDES_MAX: usize = 20_000;
/// GitHub refuse une demande qui ne dit pas de quel programme elle vient.
const AGENT: &str = "Train-it";
const SILENCE: Duration = Duration::from_secs(30);

/// Archive `tar.gz` du moteur. Son empreinte est fixée ici : un fichier différent est refusé.
struct Paquet {
    adresse: String,
    /// Autorisation publique et sans compte, demandée par le registre d'images de GitHub.
    jeton: Option<String>,
    empreinte: Option<String>,
    /// Dossiers de tête à retirer en ouvrant l'archive.
    retirer: u8,
}

pub struct Sources {
    paquets: Vec<Paquet>,
    zones: String,
    altimetrie: String,
    lieux: String,
    /// Depuis le dossier du moteur, sauf si `java` vient du système.
    java: PathBuf,
}

impl Sources {
    fn officielles() -> Self {
        // Image officielle de BRouter 1.7.11 : une couche pour le programme, une pour ses profils.
        let couche = |e: &str| Paquet {
            adresse: format!("https://ghcr.io/v2/abrensch/brouter/blobs/sha256:{e}"),
            jeton: Some("https://ghcr.io/token?scope=repository:abrensch/brouter:pull".into()),
            empreinte: Some(e.into()),
            retirer: 0,
        };
        let mut paquets = vec![
            couche("d6c4a35183f52277ebbe79bc99a3f86fbb7b041b6308077821baec37fb0d4384"),
            couche("7c8cdf460db44e734f9f771f1a32b043371e6a286f0f5004cef67ff18d5619ed"),
        ];
        let mac = cfg!(target_os = "macos");
        if mac {
            // Java 21 d'Eclipse Temurin, pour les Mac Apple Silicon.
            paquets.push(Paquet {
                adresse: "https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_aarch64_mac_hotspot_21.0.13.1_2.tar.gz".into(),
                jeton: None,
                empreinte: Some("848feb1906c7de79de4f8391636042193fbd46eff86e26299506c4656f62c260".into()),
                retirer: 1,
            });
        }
        Self {
            paquets,
            zones: "https://brouter.de/brouter/segments4".into(),
            altimetrie: "https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json".into(),
            lieux: "https://data.geopf.fr/geocodage/search".into(),
            java: if mac { "Contents/Home/bin/java" } else { "java" }.into(),
        }
    }

    pub fn choisir() -> Self {
        // --faux-itineraires <adresse> : parcours automatisé. Absent de l'app installée.
        #[cfg(debug_assertions)]
        if let Some(a) = crate::argument("--faux-itineraires") {
            return Self::fausses(&a);
        }
        Self::officielles()
    }

    #[cfg(debug_assertions)]
    fn fausses(a: &str) -> Self {
        let paquet = Paquet { adresse: format!("{a}/moteur.tgz"), jeton: None, empreinte: None, retirer: 0 };
        Self {
            paquets: vec![paquet],
            zones: format!("{a}/zones"),
            altimetrie: format!("{a}/altitudes"),
            lieux: format!("{a}/lieux"),
            java: "faux-java".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Zone {
    pub nom: String,
    pub octets: u64,
    pub recue_le: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Avancement {
    /// Nom de la zone, ou `null` pendant l'installation du moteur.
    pub zone: Option<String>,
    pub recus: u64,
    pub total: Option<u64>,
}

#[derive(Debug, Serialize)]
pub struct Etat {
    pub moteur: bool,
    pub zones: Vec<Zone>,
    pub en_cours: Option<Avancement>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Etape {
    pub lat: f64,
    pub lon: f64,
    /// Rejoint ce point en ligne droite, sans suivre les chemins.
    #[serde(default)]
    pub droit: bool,
}

/// Longitude, latitude, puis altitude du moteur, moins précise que celle de l'IGN.
pub type Point = (f64, f64, Option<f64>);

#[derive(Debug, Default, Serialize)]
pub struct Calcul {
    pub points: Vec<Point>,
    /// Zones à télécharger avant de pouvoir calculer. `points` est alors vide.
    pub manquantes: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct Lieu {
    pub nom: String,
    pub lat: f64,
    pub lon: f64,
}

pub struct Itineraires {
    dossier: PathBuf,
    sources: Sources,
    en_cours: Mutex<Option<Avancement>>,
    abandon: AtomicBool,
}

/// Libère la place de téléchargement, quelle que soit la façon dont il se termine.
struct Occupe<'a>(&'a Itineraires);
impl Drop for Occupe<'_> {
    fn drop(&mut self) {
        *self.0.avancement() = None;
    }
}

impl Itineraires {
    pub fn nouveau(b: &Base, sources: Sources) -> Self {
        Self {
            dossier: b.dossier().join(DOSSIER),
            sources,
            en_cours: Mutex::new(None),
            abandon: AtomicBool::new(false),
        }
    }

    fn avancement(&self) -> MutexGuard<'_, Option<Avancement>> {
        self.en_cours.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn moteur(&self) -> PathBuf {
        self.dossier.join(VERSION_MOTEUR)
    }
    fn zones(&self) -> PathBuf {
        self.dossier.join("zones")
    }
    fn zone(&self, nom: &str) -> PathBuf {
        self.zones().join(format!("{nom}.rd5"))
    }

    pub fn etat(&self) -> Res<Etat> {
        let mut zones = Vec::new();
        if let Ok(l) = std::fs::read_dir(self.zones()) {
            for f in l {
                let f = f?;
                let nom = f.file_name().to_string_lossy().into_owned();
                let Some(nom) = nom.strip_suffix(".rd5").filter(|n| nom_de_zone(n)) else { continue };
                let m = f.metadata()?;
                zones.push(Zone { nom: nom.into(), octets: m.len(), recue_le: m.modified()?.into() });
            }
        }
        zones.sort_by(|a, b| a.nom.cmp(&b.nom));
        Ok(Etat { moteur: self.moteur().is_dir(), zones, en_cours: self.avancement().clone() })
    }

    /// Installe le moteur s'il manque, puis reçoit les zones. Une zone déjà là est remplacée par la plus récente.
    pub async fn telecharger(&self, zones: &[String]) -> Res<()> {
        if let Some(z) = zones.iter().find(|z| !nom_de_zone(z)) {
            return Err(Erreur::DemandeRefusee(format!("zone inconnue : {z}")));
        }
        let _place = {
            let mut a = self.avancement();
            if a.is_some() {
                return Err(Erreur::DemandeRefusee("un téléchargement est déjà en cours".into()));
            }
            *a = Some(Avancement { zone: None, recus: 0, total: None });
            self.abandon.store(false, Ordering::Relaxed);
            Occupe(self)
        };
        let c = Client::builder()
            .user_agent(AGENT)
            .connect_timeout(SILENCE)
            .read_timeout(SILENCE)
            .build()
            .map_err(injoignable)?;
        if !self.moteur().is_dir() {
            self.installer(&c).await?;
        }
        std::fs::create_dir_all(self.zones())?;
        for z in zones {
            let adresse = format!("{}/{z}.rd5", self.sources.zones);
            self.recevoir(c.get(adresse), Some(z), None, &self.zone(z)).await?;
        }
        Ok(())
    }

    /// Le dossier du moteur n'apparaît sous son nom qu'une fois complet.
    async fn installer(&self, c: &Client) -> Res<()> {
        let provisoire = self.dossier.join("moteur-en-cours");
        if provisoire.exists() {
            std::fs::remove_dir_all(&provisoire)?;
        }
        std::fs::create_dir_all(&provisoire)?;
        for p in &self.sources.paquets {
            let mut demande = c.get(&p.adresse);
            if let Some(j) = &p.jeton {
                let r: Value = accepter(c.get(j)).await?.json().await.map_err(injoignable)?;
                demande = demande.bearer_auth(r["token"].as_str().unwrap_or_default());
            }
            let archive = provisoire.join("paquet.tgz");
            self.recevoir(demande, None, p.empreinte.as_deref(), &archive).await?;
            let s = Command::new("tar")
                .arg("-xzf")
                .arg(&archive)
                .arg("-C")
                .arg(&provisoire)
                .arg(format!("--strip-components={}", p.retirer))
                .status()?;
            if !s.success() {
                return Err(Erreur::TelechargementAbime("archive illisible".into()));
            }
            std::fs::remove_file(&archive)?;
        }
        Ok(std::fs::rename(&provisoire, self.moteur())?)
    }

    /// Écrit à côté puis renomme : une coupure laisse la version précédente intacte.
    async fn recevoir(&self, d: RequestBuilder, zone: Option<&str>, empreinte: Option<&str>, cible: &Path) -> Res<()> {
        let provisoire = cible.with_extension("partiel");
        let r = self.recevoir_dans(d, zone, empreinte, &provisoire).await;
        match r {
            Ok(()) => Ok(std::fs::rename(&provisoire, cible)?),
            Err(e) => {
                let _ = std::fs::remove_file(&provisoire);
                Err(e)
            }
        }
    }

    async fn recevoir_dans(
        &self,
        d: RequestBuilder,
        zone: Option<&str>,
        empreinte: Option<&str>,
        vers: &Path,
    ) -> Res<()> {
        let mut r = accepter(d).await?;
        let total = r.content_length();
        let mut f = std::fs::File::create(vers)?;
        let mut somme = Sha256::new();
        let mut recus = 0u64;
        while let Some(morceau) = r.chunk().await.map_err(injoignable)? {
            if self.abandon.load(Ordering::Relaxed) {
                return Err(Erreur::TelechargementAbandonne);
            }
            f.write_all(&morceau)?;
            somme.update(&morceau);
            recus += morceau.len() as u64;
            *self.avancement() = Some(Avancement { zone: zone.map(Into::into), recus, total });
        }
        f.sync_all()?;
        if total.is_some_and(|t| t != recus) {
            return Err(Erreur::TelechargementAbime(format!("{recus} octets reçus sur {total:?}")));
        }
        if empreinte.is_some_and(|e| e != hex::encode(somme.finalize())) {
            return Err(Erreur::TelechargementAbime("empreinte différente de celle attendue".into()));
        }
        Ok(())
    }

    pub fn abandonner(&self) {
        self.abandon.store(true, Ordering::Relaxed);
    }

    pub fn supprimer_zone(&self, nom: &str) -> Res<()> {
        if !nom_de_zone(nom) {
            return Err(Erreur::DemandeRefusee(format!("zone inconnue : {nom}")));
        }
        std::fs::remove_file(self.zone(nom)).map_err(|_| Erreur::Introuvable(nom.into()))
    }

    /// Itinéraire par les chemins, d'une étape à la suivante. `difficulte` : de 1 à 6 sur l'échelle suisse.
    pub fn calculer(&self, etapes: &[Etape], difficulte: u8) -> Res<Calcul> {
        if !(2..=ETAPES_MAX).contains(&etapes.len())
            || !(1..=6).contains(&difficulte)
            || etapes.iter().any(|e| !(e.lat.abs() <= 85.0 && e.lon.abs() <= 180.0))
        {
            return Err(Erreur::DemandeRefusee("étapes hors limites".into()));
        }
        let manquantes: BTreeSet<_> =
            etapes.iter().map(|e| zone_de(e.lat, e.lon)).filter(|z| !self.zone(z).exists()).collect();
        if !manquantes.is_empty() || !self.moteur().is_dir() {
            return Ok(Calcul { manquantes: manquantes.into_iter().collect(), ..Default::default() });
        }
        let texte = self.lancer(&demande(etapes, difficulte))?;
        // Le chemin peut sortir des zones des étapes : BRouter nomme alors celle qui lui manque.
        if let Some(z) = texte.split("datafile ").nth(1).and_then(|r| r.split(".rd5 not found").next())
            && nom_de_zone(z)
        {
            return Ok(Calcul { manquantes: vec![z.into()], ..Default::default() });
        }
        let points = points_gpx(&texte);
        if points.len() < 2 {
            let dit = texte.lines().filter(|l| !l.is_empty()).nth(1).unwrap_or("aucune réponse");
            return Err(Erreur::CheminIntrouvable(dit.into()));
        }
        Ok(Calcul { points, manquantes: vec![] })
    }

    /// Un programme par calcul : rien ne reste en mémoire, aucun port n'est ouvert.
    fn lancer(&self, demande: &str) -> Res<String> {
        let moteur = self.moteur();
        let java = &self.sources.java;
        let java = if java.as_os_str() == "java" { java.clone() } else { moteur.join(java) };
        let s = Command::new(java)
            .args(["-Xmx256M", "-XX:+UseSerialGC", "-XX:TieredStopAtLevel=1", "-DmaxRunningTime=30"])
            .arg("-cp")
            .arg(moteur.join("app/brouter.jar"))
            .arg("btools.server.BRouter")
            .arg(self.zones())
            .arg(moteur.join("profiles2"))
            .arg(demande)
            .output()?;
        if !s.status.success() {
            let dit = String::from_utf8_lossy(&s.stderr);
            return Err(Erreur::MoteurEnPanne(dit.chars().take(500).collect()));
        }
        Ok(String::from_utf8_lossy(&s.stdout).into_owned())
    }

    /// Altitudes de l'IGN pour des points (longitude, latitude). `None` hors de France.
    pub async fn altitudes(&self, points: &[(f64, f64)]) -> Res<Vec<Option<f64>>> {
        if points.len() > ALTITUDES_MAX {
            return Err(Erreur::DemandeRefusee("trace trop longue".into()));
        }
        #[derive(Deserialize)]
        struct Reponse {
            elevations: Vec<f64>,
        }
        let c = client_court()?;
        let mut toutes = Vec::with_capacity(points.len());
        for lot in points.chunks(ALTITUDES_PAR_DEMANDE) {
            let liste =
                |f: fn(&(f64, f64)) -> f64| lot.iter().map(|p| format!("{:.6}", f(p))).collect::<Vec<_>>().join("|");
            let corps = json!({ "lon": liste(|p| p.0), "lat": liste(|p| p.1), "delimiter": "|", "zonly": "true",
                "indent": "false", "measures": "false", "resource": "ign_rge_alti_wld" });
            let r: Reponse =
                accepter(c.post(&self.sources.altimetrie).json(&corps)).await?.json().await.map_err(injoignable)?;
            if r.elevations.len() != lot.len() {
                return Err(Erreur::ServiceInjoignable("altitudes incomplètes".into()));
            }
            // L'IGN répond -99999 là où il ne sait pas.
            toutes.extend(r.elevations.into_iter().map(|z| (z > -1000.0).then_some(z)));
        }
        Ok(toutes)
    }

    pub async fn lieux(&self, demande: &str) -> Res<Vec<Lieu>> {
        let question = [("q", demande), ("index", "poi,address"), ("limit", "5")];
        let adresse =
            Url::parse_with_params(&self.sources.lieux, question).map_err(|e| Erreur::DemandeRefusee(e.to_string()))?;
        let r: Value = accepter(client_court()?.get(adresse)).await?.json().await.map_err(injoignable)?;
        Ok(r["features"].as_array().into_iter().flatten().filter_map(lieu).collect())
    }
}

fn lieu(f: &Value) -> Option<Lieu> {
    let (p, c) = (&f["properties"], &f["geometry"]["coordinates"]);
    let nom = p["label"].as_str().or_else(|| p["toponym"].as_str())?;
    // Un lieu-dit n'a pas d'adresse complète : son code postal évite de confondre deux homonymes.
    let nom = match p["postcode"][0].as_str() {
        Some(code) => format!("{nom}, {code}"),
        None => nom.into(),
    };
    Some(Lieu { nom, lon: c[0].as_f64()?, lat: c[1].as_f64()? })
}

fn client_court() -> Res<Client> {
    Client::builder().user_agent(AGENT).timeout(Duration::from_secs(20)).build().map_err(injoignable)
}

async fn accepter(d: RequestBuilder) -> Res<reqwest::Response> {
    let r = d.send().await.map_err(injoignable)?;
    match r.status() {
        s if s.is_success() => Ok(r),
        StatusCode::NOT_FOUND => Err(Erreur::Introuvable("zone sans carte".into())),
        s => Err(Erreur::ServiceInjoignable(format!("réponse {}", s.as_u16()))),
    }
}

fn injoignable(e: reqwest::Error) -> Erreur {
    // Sans l'adresse : elle peut contenir le lieu recherché.
    Erreur::ServiceInjoignable(e.without_url().to_string())
}

/// Nom de la zone de 5 degrés qui contient ce point, par exemple `E5_N45`.
fn zone_de(lat: f64, lon: f64) -> String {
    let coin = |v: f64| (v / f64::from(COTE)).floor() as i32 * COTE;
    let (x, y) = (coin(lon.min(179.999)), coin(lat));
    let (est, nord) = (if x < 0 { 'W' } else { 'E' }, if y < 0 { 'S' } else { 'N' });
    format!("{est}{}_{nord}{}", x.abs(), y.abs())
}

/// Le nom devient un chemin et une adresse : seule la forme exacte est acceptée.
fn nom_de_zone(nom: &str) -> bool {
    let nombre = |s: &str, max: i32| {
        s.parse::<i32>().is_ok_and(|n| n.to_string() == s && n % COTE == 0 && (0..=max).contains(&n))
    };
    nom.split_once('_').is_some_and(|(x, y)| {
        x.strip_prefix(['E', 'W']).is_some_and(|n| nombre(n, 180))
            && y.strip_prefix(['N', 'S']).is_some_and(|n| nombre(n, 90))
    })
}

/// Réglage retenu après comparaison sur cinq sentiers balisés : préférer nettement le balisage.
fn demande(etapes: &[Etape], difficulte: u8) -> String {
    let lonlats: Vec<_> = etapes.iter().map(|e| format!("{:.6},{:.6}", e.lon, e.lat)).collect();
    // BRouter numérote le tronçon par son point de départ.
    let droits: Vec<_> =
        etapes.iter().enumerate().skip(1).filter(|(_, e)| e.droit).map(|(i, _)| (i - 1).to_string()).collect();
    let mut d = format!(
        "lonlats={}&profile=hiking-mountain&alternativeidx=0&profile:hiking_routes_preference=1.0\
         &profile:SAC_scale_limit={difficulte}&profile:SAC_scale_preferred={}",
        lonlats.join("|"),
        difficulte.min(2)
    );
    if !droits.is_empty() {
        d += &format!("&straight={}", droits.join(","));
    }
    d
}

/// BRouter écrit un point par ligne.
fn points_gpx(texte: &str) -> Vec<Point> {
    let entre = |l: &str, a: &str, b: &str| l.split_once(a)?.1.split_once(b)?.0.parse::<f64>().ok();
    texte
        .lines()
        .filter(|l| l.contains("<trkpt "))
        .filter_map(|l| Some((entre(l, "lon=\"", "\"")?, entre(l, "lat=\"", "\"")?, entre(l, "<ele>", "</ele>"))))
        .collect()
}

#[cfg(test)]
mod tests;
