//! Fichiers reçus, gardés tels quels. Tous les calculs peuvent être refaits depuis eux.

use crate::{
    base::Base,
    erreur::{Erreur, Res},
    temps,
};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct Range {
    pub empreinte: String,
    pub deja_recu: bool,
}

pub fn dossier(base: &Base) -> PathBuf {
    base.dossier().join("originaux")
}

fn valide(empreinte: &str) -> bool {
    empreinte.len() == 64 && empreinte.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn ranger(base: &Base, nom: &str, contenu: &[u8]) -> Res<Range> {
    let empreinte = hex::encode(Sha256::digest(contenu));
    let chemin = dossier(base).join(&empreinte);
    if !chemin.exists() {
        ecrire_entier(&chemin, contenu)?;
    }
    let ajoutees = base.avec_ecriture(|db| {
        Ok(db.execute(
            "INSERT INTO originaux VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
            (&empreinte, nom, contenu.len() as i64, temps::maintenant()),
        )?)
    })?;
    Ok(Range { empreinte, deja_recu: ajoutees == 0 })
}

pub fn lire(base: &Base, empreinte: &str) -> Res<Vec<u8>> {
    if !valide(empreinte) {
        return Err(Erreur::DemandeRefusee("empreinte invalide".into()));
    }
    let contenu = std::fs::read(dossier(base).join(empreinte)).map_err(|_| Erreur::Introuvable(empreinte.into()))?;
    if hex::encode(Sha256::digest(&contenu)) != empreinte {
        return Err(Erreur::Introuvable(format!("{empreinte} est abîmé")));
    }
    Ok(contenu)
}

/// Écrit à côté puis renomme : une coupure ne laisse jamais un fichier à moitié écrit.
pub fn ecrire_entier(chemin: &Path, contenu: &[u8]) -> Res<()> {
    let parent = chemin.parent().ok_or_else(|| Erreur::DemandeRefusee("chemin sans dossier".into()))?;
    std::fs::create_dir_all(parent)?;
    let provisoire = chemin.with_extension("partiel");
    let mut f = std::fs::File::create(&provisoire)?;
    f.write_all(contenu)?;
    f.sync_all()?;
    std::fs::rename(&provisoire, chemin)?;
    Ok(())
}
