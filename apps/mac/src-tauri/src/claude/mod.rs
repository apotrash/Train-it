//! Le compte Claude de la personne, relié par l'app Claude du Mac.
//!
//! Claude lance ce même programme avec `--claude` (`serveur.rs`). Il lit la base et n'y écrit jamais :
//! un ressenti ou une proposition se pose dans `claude/depots`, et l'app décide quoi en faire.

pub mod serveur;

use crate::{
    base::{Base, nouvel_id},
    erreur::{Erreur, Res},
    originaux::ecrire_entier,
    temps,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::Write;
use std::path::{Path, PathBuf};

const AUTORISE: &str = "claude.autorise";
const OUTILS: &str = include_str!("outils.json");
/// Au-delà, Claude doit attendre que la personne ait trié.
const DEPOTS_MAX: usize = 20;

#[derive(Serialize)]
pub struct Etat {
    autorise: bool,
    dernier_acces: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Depot {
    pub id: String,
    pub le: String,
    #[serde(flatten)]
    pub contenu: Contenu,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Contenu {
    Ressenti { jour: String, sortie_id: Option<String>, saisie: serveur::Saisie },
    Proposition(serveur::Proposition),
}

fn dossier_depots(donnees: &Path) -> PathBuf {
    donnees.join("claude").join("depots")
}

fn fichier_acces(donnees: &Path) -> PathBuf {
    donnees.join("claude").join("dernier-acces")
}

pub fn etat(b: &Base) -> Res<Etat> {
    Ok(Etat {
        autorise: b.reglage_local(AUTORISE)?.as_deref() == Some("1"),
        dernier_acces: std::fs::read_to_string(fichier_acces(b.dossier())).ok(),
    })
}

pub fn regler(b: &Base, actif: bool) -> Res<()> {
    b.regler_local(AUTORISE, if actif { "1" } else { "0" })
}

/// Fabrique l'extension puis l'ouvre dans l'app Claude.
pub fn installer(donnees: &Path, programme: &Path) -> Res<()> {
    let fichier = donnees.join("claude").join("Train-it.mcpb");
    ecrire_entier(&fichier, &extension(donnees, programme)?)?;
    let ouverte =
        !cfg!(target_os = "macos") || std::process::Command::new("/usr/bin/open").arg(&fichier).status()?.success();
    if !ouverte {
        return Err(Erreur::ClaudeAbsent);
    }
    Ok(())
}

/// L'extension ne contient qu'un lanceur : mettre Train-it à jour met aussi à jour ce que Claude utilise.
fn extension(donnees: &Path, programme: &Path) -> Res<Vec<u8>> {
    let outils: Vec<Value> = serde_json::from_str(OUTILS).expect("outils.json");
    let manifeste = json!({
        "manifest_version": "0.3",
        "name": "train-it",
        "display_name": "Train-it",
        "version": env!("CARGO_PKG_VERSION"),
        "description": "Lire ton planning, tes sorties et ta récupération, et proposer des séances.",
        "author": { "name": "Train-it" },
        "icon": "icon.png",
        "server": {
            "type": "binary",
            "entry_point": "server/lancer.sh",
            // Par `sh` : le droit d'exécution d'un fichier ne survit pas toujours à une archive.
            "mcp_config": { "command": "/bin/sh", "args": ["${__dirname}/server/lancer.sh"] },
        },
        "tools": outils.iter().map(|o| json!({ "name": o["name"], "description": o["title"] })).collect::<Vec<_>>(),
        "compatibility": { "platforms": ["darwin"] },
    });
    let lanceur = format!(
        "#!/bin/sh\nexec {} --claude --donnees {}\n",
        entre_apostrophes(&programme.display().to_string()),
        entre_apostrophes(&donnees.display().to_string()),
    );
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    let mut ajouter = |nom: &str, octets: &[u8]| -> std::io::Result<()> {
        z.start_file(nom, options).map_err(std::io::Error::other)?;
        z.write_all(octets)
    };
    ajouter("manifest.json", manifeste.to_string().as_bytes())?;
    ajouter("server/lancer.sh", lanceur.as_bytes())?;
    ajouter("icon.png", include_bytes!("../../icons/icon.png"))?;
    Ok(z.finish().map_err(std::io::Error::other)?.into_inner())
}

/// Un chemin peut contenir une espace ou une apostrophe.
fn entre_apostrophes(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

/// Triés par date : l'identifiant commence par l'heure.
pub fn noms_depots(donnees: &Path) -> Vec<String> {
    let mut noms: Vec<String> = std::fs::read_dir(dossier_depots(donnees))
        .into_iter()
        .flatten()
        .filter_map(|f| Some(f.ok()?.file_name().to_str()?.strip_suffix(".json")?.to_string()))
        .collect();
    noms.sort();
    noms
}

pub fn depots(donnees: &Path) -> Res<Vec<Depot>> {
    let lire = |id: &String| -> Res<Option<Depot>> {
        match std::fs::read(dossier_depots(donnees).join(format!("{id}.json"))) {
            // Retiré par l'app entre-temps.
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
            Ok(o) => Ok(serde_json::from_slice(&o).inspect_err(|e| eprintln!("dépôt {id} : {e}")).ok()),
        }
    };
    noms_depots(donnees).iter().filter_map(|id| lire(id).transpose()).collect()
}

fn deposer(donnees: &Path, contenu: Contenu) -> Res<()> {
    if noms_depots(donnees).len() >= DEPOTS_MAX {
        return Err(Erreur::DemandeRefusee(
            "trop de demandes attendent déjà dans Train-it ; la personne doit d'abord ouvrir l'app et les trier".into(),
        ));
    }
    let d = Depot { id: nouvel_id(), le: temps::maintenant(), contenu };
    let texte = serde_json::to_vec(&d).map_err(|e| Erreur::DemandeRefusee(e.to_string()))?;
    ecrire_entier(&dossier_depots(donnees).join(format!("{}.json", d.id)), &texte)
}

pub fn retirer(donnees: &Path, id: &str) -> Res<()> {
    // L'identifiant devient un nom de fichier : il ne doit pas pouvoir désigner autre chose.
    let id = uuid::Uuid::parse_str(id).map_err(|e| Erreur::DemandeRefusee(e.to_string()))?;
    match std::fs::remove_file(dossier_depots(donnees).join(format!("{id}.json"))) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests;
