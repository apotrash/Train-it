//! Seul chemin d'écriture des données suivies. Il garantit, sans que l'appelant y pense :
//! un identifiant unique, la date, l'appareil, la marque de suppression et l'historique.

use super::{nouvel_id, reglage_local};
use crate::{
    erreur::{Erreur, Res},
    temps,
};
use base64::{Engine, prelude::BASE64_STANDARD};
use rusqlite::{Connection, Transaction, types::Value as Sql};
use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::BTreeSet;

/// Les données suivies.
pub const TABLES: &[&str] = &[
    "profils",
    "reglages",
    "courses",
    "seances",
    "sorties",
    "sante_jours",
    "pesees",
    "ressentis",
    "creneaux_occupes",
    "ajustements",
    "traces",
];
const RESERVEES: &[&str] = &["id", "profil_id", "cree_le", "modifie_le", "appareil_id", "supprime_le"];

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Operation {
    /// Crée la ligne, ou change seulement les champs donnés si elle existe.
    Enregistrer {
        table: String,
        id: Option<String>,
        champs: Map<String, Value>,
    },
    /// Pose une marque de suppression. La ligne reste, pour prévenir les autres appareils.
    Supprimer {
        table: String,
        id: String,
    },
    Retablir {
        table: String,
        id: String,
    },
    Courbes {
        sortie_id: String,
        base64: String,
    },
    Indicateur {
        sortie_id: String,
        nom: String,
        version: i64,
        valeur: Value,
    },
}

/// Applique toutes les opérations ou aucune. Rend l'identifiant touché par chacune.
pub fn ecrire(db: &mut Connection, origine: &str, operations: &[Operation]) -> Res<Vec<String>> {
    let manque = || Erreur::BaseIndisponible("profil absent".into());
    let appareil = reglage_local(db, "appareil")?.ok_or_else(manque)?;
    let profil = reglage_local(db, "profil")?.ok_or_else(manque)?;
    let t = db.transaction()?;
    let c = Contexte { t: &t, appareil, profil, origine, le: temps::maintenant() };
    let ids = operations.iter().map(|o| c.appliquer(o)).collect::<Res<Vec<_>>>()?;
    t.commit()?;
    Ok(ids)
}

struct Contexte<'a> {
    t: &'a Transaction<'a>,
    appareil: String,
    profil: String,
    origine: &'a str,
    le: String,
}

impl Contexte<'_> {
    fn appliquer(&self, o: &Operation) -> Res<String> {
        match o {
            Operation::Enregistrer { table, id, champs } => self.enregistrer(suivie(table)?, id.as_deref(), champs),
            Operation::Supprimer { table, id } => self.marquer(suivie(table)?, id, Some(&self.le)),
            Operation::Retablir { table, id } => self.marquer(suivie(table)?, id, None),
            Operation::Courbes { sortie_id, base64 } => {
                let octets = BASE64_STANDARD
                    .decode(base64)
                    .map_err(|e| Erreur::DemandeRefusee(format!("mesures illisibles : {e}")))?;
                self.t.execute(
                    "INSERT INTO courbes VALUES (?, ?) ON CONFLICT (sortie_id) DO UPDATE SET donnees = excluded.donnees",
                    (sortie_id, octets),
                )?;
                Ok(sortie_id.clone())
            }
            Operation::Indicateur { sortie_id, nom, version, valeur } => {
                self.t.execute(
                    "INSERT INTO indicateurs VALUES (?, ?, ?, ?, ?) ON CONFLICT (sortie_id, nom)
                     DO UPDATE SET version = excluded.version, valeur = excluded.valeur, calcule_le = excluded.calcule_le",
                    (sortie_id, nom, version, valeur.to_string(), &self.le),
                )?;
                Ok(sortie_id.clone())
            }
        }
    }

    fn enregistrer(&self, table: &str, id: Option<&str>, champs: &Map<String, Value>) -> Res<String> {
        let connues = colonnes(self.t, table)?;
        for nom in champs.keys() {
            if RESERVEES.contains(&nom.as_str()) || !connues.contains(nom) {
                return Err(Erreur::DemandeRefusee(format!("champ inconnu ou réservé : {table}.{nom}")));
            }
        }
        let id = id.map_or_else(nouvel_id, String::from);
        match self.ligne(table, &id)? {
            None => self.creer(table, &id, champs, &connues)?,
            Some(avant) => self.changer(table, &id, champs, &avant)?,
        }
        Ok(id)
    }

    fn creer(&self, table: &str, id: &str, champs: &Map<String, Value>, connues: &BTreeSet<String>) -> Res<()> {
        let mut noms = vec!["id", "cree_le", "modifie_le", "appareil_id"];
        let mut valeurs: Vec<Sql> =
            [id, &self.le, &self.le, &self.appareil].into_iter().map(|v| Sql::Text(v.into())).collect();
        if connues.contains("profil_id") {
            noms.push("profil_id");
            valeurs.push(Sql::Text(self.profil.clone()));
        }
        for (nom, v) in champs {
            noms.push(nom);
            valeurs.push(vers_sql(v)?);
        }
        let marques = vec!["?"; noms.len()].join(", ");
        self.t.execute(
            &format!("INSERT INTO {table} ({}) VALUES ({marques})", noms.join(", ")),
            rusqlite::params_from_iter(valeurs),
        )?;
        self.noter(table, id, None, &Value::Object(champs.clone()))
    }

    fn changer(&self, table: &str, id: &str, champs: &Map<String, Value>, avant: &Map<String, Value>) -> Res<()> {
        let mut noms = Vec::new();
        let mut valeurs = Vec::new();
        let (mut ancien, mut nouveau) = (Map::new(), Map::new());
        for (nom, v) in champs {
            let actuelle = avant.get(nom).unwrap_or(&Value::Null);
            if egales(actuelle, v) {
                continue;
            }
            noms.push(format!("{nom} = ?"));
            valeurs.push(vers_sql(v)?);
            ancien.insert(nom.clone(), actuelle.clone());
            nouveau.insert(nom.clone(), v.clone());
        }
        if noms.is_empty() {
            return Ok(());
        }
        valeurs.extend([&self.le, &self.appareil].map(|v| Sql::Text(v.clone())));
        valeurs.push(Sql::Text(id.into()));
        self.t.execute(
            &format!("UPDATE {table} SET {}, modifie_le = ?, appareil_id = ? WHERE id = ?", noms.join(", ")),
            rusqlite::params_from_iter(valeurs),
        )?;
        self.noter(table, id, Some(&Value::Object(ancien)), &Value::Object(nouveau))
    }

    fn marquer(&self, table: &str, id: &str, le: Option<&str>) -> Res<String> {
        let avant = self.ligne(table, id)?.ok_or_else(|| Erreur::Introuvable(format!("{table} {id}")))?;
        let ancien = avant.get("supprime_le").cloned().unwrap_or(Value::Null);
        if ancien.is_null() != le.is_none() {
            self.t.execute(
                &format!("UPDATE {table} SET supprime_le = ?, modifie_le = ?, appareil_id = ? WHERE id = ?"),
                (le, &self.le, &self.appareil, id),
            )?;
            let etat = |v: Value| Value::Object(Map::from_iter([("supprime_le".to_string(), v)]));
            self.noter(table, id, Some(&etat(ancien)), &etat(le.into()))?;
        }
        Ok(id.into())
    }

    fn ligne(&self, table: &str, id: &str) -> Res<Option<Map<String, Value>>> {
        Ok(super::lire(self.t, &format!("SELECT * FROM {table} WHERE id = ?"), &[id.into()])?.pop())
    }

    fn noter(&self, table: &str, id: &str, avant: Option<&Value>, apres: &Value) -> Res<()> {
        self.t.execute(
            "INSERT INTO historique (le, appareil_id, origine, nom_table, ligne_id, avant, apres) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (&self.le, &self.appareil, self.origine, table, id, avant.map(Value::to_string), apres.to_string()),
        )?;
        Ok(())
    }
}

/// Le nom rendu vient de la liste ci-dessus, jamais du texte reçu.
fn suivie(table: &str) -> Res<&'static str> {
    TABLES
        .iter()
        .find(|t| **t == table)
        .copied()
        .ok_or_else(|| Erreur::DemandeRefusee(format!("table inconnue : {table}")))
}

fn colonnes(db: &Connection, table: &str) -> Res<BTreeSet<String>> {
    let mut q = db.prepare_cached("SELECT name FROM pragma_table_info(?)")?;
    Ok(q.query_map([table], |l| l.get(0))?.collect::<Result<_, _>>()?)
}

/// SQLite rend 10.0 là où l'écran a écrit 10, et 1 là où il a écrit `true`.
fn egales(en_base: &Value, recue: &Value) -> bool {
    match (en_base, recue) {
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        (Value::Number(a), Value::Bool(b)) => a.as_i64() == Some(i64::from(*b)),
        (Value::String(a), Value::Array(_) | Value::Object(_)) => {
            serde_json::from_str::<Value>(a).is_ok_and(|a| a == *recue)
        }
        _ => en_base == recue,
    }
}

pub fn vers_sql(v: &Value) -> Res<Sql> {
    Ok(match v {
        Value::Null => Sql::Null,
        Value::Bool(b) => Sql::Integer(i64::from(*b)),
        Value::Number(n) => match n.as_i64() {
            Some(i) => Sql::Integer(i),
            None => Sql::Real(n.as_f64().ok_or_else(|| Erreur::DemandeRefusee("nombre hors limites".into()))?),
        },
        Value::String(s) => Sql::Text(s.clone()),
        Value::Array(_) | Value::Object(_) => Sql::Text(v.to_string()),
    })
}
