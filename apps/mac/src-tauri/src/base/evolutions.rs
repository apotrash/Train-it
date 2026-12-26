//! Évolutions numérotées de la base. Une évolution publiée ne se modifie plus : on en ajoute une.

use crate::{
    erreur::{Erreur, Res},
    temps,
};
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::path::Path;

pub const EVOLUTIONS: &[(&str, &str)] = &[
    ("0001_socle", include_str!("../../migrations/0001_socle.sql")),
    ("0002_courses", include_str!("../../migrations/0002_courses.sql")),
    ("0003_traces", include_str!("../../migrations/0003_traces.sql")),
];

const COPIES_GARDEES: usize = 3;

pub fn version(db: &Connection) -> Res<usize> {
    Ok(db.pragma_query_value(None, "user_version", |l| l.get::<_, i64>(0))? as usize)
}

pub fn empreinte(sql: &str) -> String {
    hex::encode(Sha256::digest(sql.as_bytes()))
}

/// Applique les évolutions manquantes, chacune dans sa transaction.
/// Une copie de la base est faite avant, sauf si la base est neuve.
pub fn appliquer(db: &mut Connection, evolutions: &[(&str, &str)], copies: &Path) -> Res<()> {
    let faite = version(db)?;
    if faite > evolutions.len() {
        return Err(Erreur::BasePlusRecente);
    }
    if faite == evolutions.len() {
        return Ok(());
    }
    if faite > 0 {
        copier_avant(db, faite, copies)?;
    }
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS evolutions (
           numero INTEGER PRIMARY KEY, nom TEXT NOT NULL, empreinte TEXT NOT NULL, appliquee_le TEXT NOT NULL
         ) STRICT",
    )?;
    for (i, (nom, sql)) in evolutions.iter().enumerate().skip(faite) {
        let t = db.transaction()?;
        t.execute_batch(sql)?;
        t.execute(
            "INSERT INTO evolutions VALUES (?, ?, ?, ?)",
            (i as i64 + 1, nom, empreinte(sql), temps::maintenant()),
        )?;
        t.pragma_update(None, "user_version", i as i64 + 1)?;
        t.commit()?;
    }
    Ok(())
}

fn copier_avant(db: &Connection, version: usize, copies: &Path) -> Res<()> {
    std::fs::create_dir_all(copies)?;
    let nom = format!("base-v{version:04}-{}.db", chrono::Utc::now().format("%Y%m%dT%H%M%S%3f"));
    db.backup("main", copies.join(nom), None::<fn(rusqlite::backup::Progress)>)?;
    let mut anciennes: Vec<_> = std::fs::read_dir(copies)?
        .filter_map(|f| f.ok().map(|f| f.path()))
        .filter(|p| {
            p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("base-v") && n.ends_with(".db"))
        })
        .collect();
    // Tri par date de copie, inscrite à la fin du nom.
    anciennes
        .sort_by_key(|p| p.file_stem().and_then(|n| n.to_str()).and_then(|n| n.rsplit('-').next()).map(String::from));
    let trop = anciennes.len().saturating_sub(COPIES_GARDEES);
    for p in &anciennes[..trop] {
        std::fs::remove_file(p)?;
    }
    Ok(())
}
