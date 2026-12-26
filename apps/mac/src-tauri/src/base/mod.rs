//! Accès à la base SQLite. Les écrans ne peuvent que lire, ou passer par `ecrire`.

mod ecriture;
pub mod evolutions;

pub use ecriture::{Operation, TABLES, ecrire};

use crate::erreur::{Erreur, Res};
use crate::temps;
use rusqlite::{Connection, OpenFlags, OptionalExtension, types::ValueRef};
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

struct Connexions {
    ecriture: Connection,
    lecture: Connection,
}

pub struct Base {
    dossier: PathBuf,
    // Une base abîmée n'empêche pas l'app de s'ouvrir : elle doit pouvoir proposer une restauration.
    connexions: Mutex<Result<Connexions, String>>,
}

fn verrou<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Base {
    pub fn ouvrir(dossier: &Path) -> Res<Self> {
        std::fs::create_dir_all(dossier)?;
        let connexions = Mutex::new(connecter(dossier).map_err(|e| e.to_string()));
        Ok(Self { dossier: dossier.into(), connexions })
    }

    pub fn dossier(&self) -> &Path {
        &self.dossier
    }

    pub fn fichier(&self) -> PathBuf {
        self.dossier.join("train-it.db")
    }

    fn avec<T>(&self, f: impl FnOnce(&mut Connexions) -> Res<T>) -> Res<T> {
        match &mut *verrou(&self.connexions) {
            Ok(c) => f(c),
            Err(e) => Err(Erreur::BaseIndisponible(e.clone())),
        }
    }

    pub fn avec_ecriture<T>(&self, f: impl FnOnce(&mut Connection) -> Res<T>) -> Res<T> {
        self.avec(|c| f(&mut c.ecriture))
    }

    pub fn lire(&self, sql: &str, parametres: &[Value]) -> Res<Vec<Map<String, Value>>> {
        self.avec(|c| lire(&c.lecture, sql, parametres))
    }

    pub fn blob(&self, sql: &str, id: &str) -> Res<Option<Vec<u8>>> {
        self.avec(|c| Ok(c.lecture.query_row(sql, [id], |l| l.get(0)).optional()?))
    }

    /// Contrôle complet. Une base abîmée est refermée : plus rien ne s'y écrit avant une restauration.
    pub fn controler(&self) -> Res<()> {
        let fichier = self.fichier();
        // Sur une connexion à part, pour ne pas faire attendre les écrans.
        let r = self
            .avec(|_| Ok(()))
            .and_then(|()| controler(&Connection::open_with_flags(&fichier, OpenFlags::SQLITE_OPEN_READ_ONLY)?));
        if let Err(e) = &r {
            let mut c = verrou(&self.connexions);
            if c.is_ok() {
                *c = Err(e.to_string());
            }
        }
        r
    }

    /// Remplace la base par un fichier déjà vérifié. L'ancienne est mise de côté, jamais effacée.
    pub fn remplacer(&self, nouvelle: &Path) -> Res<PathBuf> {
        let mut c = verrou(&self.connexions);
        *c = Err("remplacement en cours".into());
        let actuelle = self.fichier();
        let cote =
            self.dossier.join(format!("avant-restauration-{}.db", chrono::Utc::now().format("%Y%m%dT%H%M%S%3f")));
        // Le journal suit la base : il peut contenir des écritures pas encore reportées.
        for suffixe in ["-wal", "-shm"] {
            let de = PathBuf::from(format!("{}{suffixe}", actuelle.display()));
            if de.exists() {
                std::fs::rename(de, format!("{}{suffixe}", cote.display()))?;
            }
        }
        if actuelle.exists() {
            std::fs::rename(&actuelle, &cote)?;
        }
        std::fs::rename(nouvelle, &actuelle)?;
        *c = connecter(&self.dossier).map_err(|e| e.to_string());
        match &*c {
            Ok(_) => Ok(cote),
            Err(e) => Err(Erreur::BaseIndisponible(e.clone())),
        }
    }

    /// Efface la base, ses anciennes copies et les fichiers reçus, puis repart d'une base neuve.
    pub fn vider(&self) -> Res<()> {
        let mut c = verrou(&self.connexions);
        *c = Err("suppression en cours".into());
        let effacer = || -> std::io::Result<()> {
            for f in std::fs::read_dir(&self.dossier)? {
                let f = f?;
                let nom = f.file_name().to_string_lossy().into_owned();
                if ["originaux", "avant-evolution", "claude", crate::itineraire::DOSSIER].contains(&nom.as_str()) {
                    std::fs::remove_dir_all(f.path())?;
                } else if nom == "memoire.csv" || nom.contains(".db") {
                    std::fs::remove_file(f.path())?;
                }
            }
            Ok(())
        };
        let r = effacer();
        *c = connecter(&self.dossier).map_err(|e| e.to_string());
        Ok(r?)
    }

    pub fn reglage_local(&self, cle: &str) -> Res<Option<String>> {
        self.avec(|c| reglage_local(&c.lecture, cle))
    }

    pub fn regler_local(&self, cle: &str, valeur: &str) -> Res<()> {
        self.avec(|c| regler_local(&c.ecriture, cle, valeur))
    }
}

/// Lecture depuis un autre programme que l'app. Rien n'est créé, mis à jour ni écrit.
pub struct Lecteur(Connection);

impl Lecteur {
    pub fn ouvrir(dossier: &Path) -> Res<Self> {
        let db = Connection::open_with_flags(dossier.join("train-it.db"), OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        db.execute_batch("PRAGMA busy_timeout = 5000;")?;
        match evolutions::version(&db)?.cmp(&evolutions::EVOLUTIONS.len()) {
            std::cmp::Ordering::Equal => Ok(Self(db)),
            std::cmp::Ordering::Greater => Err(Erreur::BasePlusRecente),
            std::cmp::Ordering::Less => Err(Erreur::BaseIndisponible("mise à jour en attente".into())),
        }
    }

    pub fn lire(&self, sql: &str, parametres: &[Value]) -> Res<Vec<Map<String, Value>>> {
        lire(&self.0, sql, parametres)
    }

    pub fn reglage_local(&self, cle: &str) -> Res<Option<String>> {
        reglage_local(&self.0, cle)
    }
}

fn connecter(dossier: &Path) -> Res<Connexions> {
    let fichier = dossier.join("train-it.db");
    let mut ecriture = Connection::open(&fichier)?;
    ecriture.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
    )?;
    evolutions::appliquer(&mut ecriture, evolutions::EVOLUTIONS, &dossier.join("avant-evolution"))?;
    premiere_ouverture(&mut ecriture)?;
    let lecture = Connection::open_with_flags(&fichier, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    lecture.execute_batch("PRAGMA busy_timeout = 5000;")?;
    Ok(Connexions { ecriture, lecture })
}

/// Crée l'appareil et le premier profil. Rien n'y décrit une personne : tout se règle dans l'app.
fn premiere_ouverture(db: &mut Connection) -> Res<()> {
    if reglage_local(db, "profil")?.is_some() {
        return Ok(());
    }
    let (appareil, profil, le) = (nouvel_id(), nouvel_id(), temps::maintenant());
    let t = db.transaction()?;
    t.execute("INSERT INTO appareils VALUES (?, 'Mac', ?)", (&appareil, &le))?;
    t.execute(
        "INSERT INTO profils (id, cree_le, modifie_le, appareil_id) VALUES (?1, ?2, ?2, ?3)",
        (&profil, &le, &appareil),
    )?;
    regler_local(&t, "appareil", &appareil)?;
    regler_local(&t, "profil", &profil)?;
    t.commit()?;
    Ok(())
}

pub fn nouvel_id() -> String {
    uuid::Uuid::now_v7().to_string()
}

pub fn reglage_local(db: &Connection, cle: &str) -> Res<Option<String>> {
    Ok(db.query_row("SELECT valeur FROM reglages_locaux WHERE cle = ?", [cle], |l| l.get(0)).optional()?)
}

pub fn regler_local(db: &Connection, cle: &str, valeur: &str) -> Res<()> {
    db.execute(
        "INSERT INTO reglages_locaux VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur = excluded.valeur",
        (cle, valeur),
    )?;
    Ok(())
}

pub fn controler(db: &Connection) -> Res<()> {
    let r: String = db.query_row("PRAGMA integrity_check(1)", [], |l| l.get(0))?;
    if r == "ok" { Ok(()) } else { Err(Erreur::BaseIndisponible(r)) }
}

fn lire(db: &Connection, sql: &str, parametres: &[Value]) -> Res<Vec<Map<String, Value>>> {
    let debut = sql.trim_start().get(..6).unwrap_or_default().to_ascii_uppercase();
    if !(debut == "SELECT" || debut.starts_with("WITH")) {
        return Err(Erreur::DemandeRefusee("seule la lecture est permise".into()));
    }
    let mut q = db.prepare_cached(sql)?;
    if !q.readonly() {
        return Err(Erreur::DemandeRefusee("seule la lecture est permise".into()));
    }
    let noms: Vec<String> = q.column_names().map(String::from).collect();
    let valeurs = parametres.iter().map(ecriture::vers_sql).collect::<Res<Vec<_>>>()?;
    let mut lignes = q.query(rusqlite::params_from_iter(valeurs))?;
    let mut sorties = Vec::new();
    while let Some(l) = lignes.next()? {
        let mut o = Map::with_capacity(noms.len());
        for (i, nom) in noms.iter().enumerate() {
            o.insert(nom.clone(), vers_json(l.get_ref(i)?)?);
        }
        sorties.push(o);
    }
    Ok(sorties)
}

fn vers_json(v: ValueRef<'_>) -> Res<Value> {
    Ok(match v {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(n) => n.into(),
        ValueRef::Real(x) => x.into(),
        ValueRef::Text(t) => String::from_utf8_lossy(t).into_owned().into(),
        ValueRef::Blob(_) => {
            return Err(Erreur::DemandeRefusee("les mesures se lisent avec `courbes_lire`".into()));
        }
    })
}

#[cfg(test)]
mod tests;
