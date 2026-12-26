//! Appels à l'API Claude. La clé vient du trousseau et ne ressort jamais vers l'écran.
//! Avant chaque appel, son coût le plus élevé attendu doit tenir dans le plafond du mois.

mod courses;
mod seances;
#[cfg(test)]
mod tests;

pub use courses::{ALire, Lecture, chercher, lire};
pub use seances::composer;

use crate::{
    base::Base,
    coffre::Coffre,
    erreur::{Erreur, Res},
    temps,
};
use anthropic::{
    ApiErrorKind, CallError, Client,
    types::messages::{EffortLevel, JsonOutputFormat, Message, MessageCreateParams, OutputConfig, StopReason, Usage},
};
use chrono::{DateTime, Local, TimeZone, Utc};
use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

const MODELE: &str = "claude-haiku-5-5";
const CLE: &str = "ia.cle";
const PLAFOND: &str = "ia.plafond_usd";
const PLAFOND_DEFAUT_USD: f64 = 5.0;
const REPRISES_MAX: usize = 3;
/// Une demande de l'IA lit plusieurs pages d'affilée : elle peut durer quelques minutes.
const DELAI: Duration = Duration::from_secs(300);

/// Prix par million de jetons, lus le 25 décembre 2026 : entrée et sortie, puis tarif des longues demandes.
const PRIX: (f64, f64) = (0.10, 0.50);
const PRIX_LONG: (f64, f64) = (0.50, 2.50);
const SEUIL_LONG: i64 = 100_000;
const PRIX_RECHERCHE: f64 = 0.01;

#[derive(Debug, Serialize)]
pub struct Etat {
    pub cle_presente: bool,
    pub depense_usd: f64,
    pub plafond_usd: f64,
}

pub fn etat(b: &Base, coffre: &dyn Coffre) -> Res<Etat> {
    Ok(Etat {
        cle_presente: coffre.lire(CLE)?.is_some(),
        depense_usd: depense_du_mois(b, Utc::now())?,
        plafond_usd: plafond(b)?,
    })
}

/// Vérifie la clé auprès du service, sans frais, puis la range.
pub async fn ranger_cle(coffre: &dyn Coffre, cle: &str) -> Res<()> {
    let cle = cle.trim();
    if cle.is_empty() {
        return Err(Erreur::CleRefusee);
    }
    client(cle)?.models().retrieve(MODELE).await.map_err(traduire)?;
    coffre.ranger(CLE, cle)
}

pub fn oublier_cle(coffre: &dyn Coffre) -> Res<()> {
    coffre.effacer(CLE)
}

pub fn regler_plafond(b: &Base, usd: f64) -> Res<()> {
    if !usd.is_finite() || usd < 0.0 {
        return Err(Erreur::DemandeRefusee("plafond invalide".into()));
    }
    b.regler_local(PLAFOND, &usd.to_string())
}

pub fn client_range(coffre: &dyn Coffre) -> Res<Client> {
    client(&coffre.lire(CLE)?.ok_or(Erreur::CleAbsente)?)
}

fn client(cle: &str) -> Res<Client> {
    Client::builder().api_key(cle).timeout(DELAI).build().map_err(|_| Erreur::CleRefusee)
}

fn plafond(b: &Base) -> Res<f64> {
    Ok(b.reglage_local(PLAFOND)?.and_then(|p| p.parse().ok()).unwrap_or(PLAFOND_DEFAUT_USD))
}

fn depense_du_mois(b: &Base, maintenant: DateTime<Utc>) -> Res<f64> {
    use chrono::Datelike;
    let ici = maintenant.with_timezone(&Local);
    let debut = Local.with_ymd_and_hms(ici.year(), ici.month(), 1, 0, 0, 0).earliest().unwrap_or(ici);
    let l = b.lire(
        "SELECT coalesce(sum(cout_usd), 0.0) AS total FROM ia_appels WHERE le >= ?",
        &[temps::iso(debut.with_timezone(&Utc)).into()],
    )?;
    Ok(l.first().and_then(|l| l["total"].as_f64()).unwrap_or(0.0))
}

/// Une tâche confiée à l'IA. `reserve_usd` est le coût le plus élevé attendu.
struct Tache {
    nom: &'static str,
    reserve_usd: f64,
    schema: &'static str,
}

struct Reponse {
    donnees: Value,
    /// Tous les blocs reçus, pour retrouver les pages lues.
    blocs: Vec<Value>,
}

/// Pose la question, reprend une réponse mise en pause, note la dépense et rend le JSON demandé.
async fn demander(b: &Base, c: &Client, tache: &Tache, params: MessageCreateParams) -> Res<Reponse> {
    if depense_du_mois(b, Utc::now())? + tache.reserve_usd > plafond(b)? {
        return Err(Erreur::PlafondAtteint);
    }
    let schema: Value = serde_json::from_str(tache.schema).expect("schéma embarqué valide");
    let mut params =
        params.output_config(OutputConfig::new().effort(EffortLevel::Medium).format(JsonOutputFormat::new(schema)));
    let mut blocs = Vec::new();
    let mut depense = 0.0;
    for _ in 0..=REPRISES_MAX {
        let m: Message = match c.messages().create(&params).await {
            Ok(m) => m,
            Err(e) => {
                // Sans réponse, le coût réel est inconnu : on compte le plus élevé, jamais zéro.
                if !matches!(e, CallError::Api(_) | CallError::Request(_)) {
                    noter(b, tache, None, (tache.reserve_usd - depense).max(0.0))?;
                }
                return Err(traduire(e));
            }
        };
        let cout = cout(&m.usage);
        depense += cout;
        noter(b, tache, Some(&m.usage), cout)?;
        let json = serde_json::to_value(&m).map_err(|e| Erreur::ReponseInexploitable(e.to_string()))?;
        blocs.extend(json["content"].as_array().cloned().unwrap_or_default());
        match m.stop_reason {
            Some(StopReason::EndTurn) => {
                let texte = blocs.iter().rev().find(|b| b["type"] == "text").and_then(|b| b["text"].as_str());
                let donnees = serde_json::from_str(texte.unwrap_or_default())
                    .map_err(|e| Erreur::ReponseInexploitable(e.to_string()))?;
                return Ok(Reponse { donnees, blocs });
            }
            Some(StopReason::PauseTurn) if depense < tache.reserve_usd => params = params.add_message(m),
            autre => return Err(Erreur::ReponseInexploitable(format!("arrêt : {autre:?}"))),
        }
    }
    Err(Erreur::ReponseInexploitable("trop de reprises".into()))
}

fn recherches(u: &Usage) -> i64 {
    u.server_tool_use.as_ref().map_or(0, |s| s.web_search_requests)
}

/// Coût estimé. Le total d'entrée réunit plusieurs passages : au-delà du seuil, le tarif long est compté.
#[expect(clippy::cast_precision_loss, reason = "les jetons restent loin de 2^52")]
fn cout(u: &Usage) -> f64 {
    let lus = u.cache_read_input_tokens.unwrap_or(0);
    let ecrits = u.cache_creation_input_tokens.unwrap_or(0);
    let (entree, sortie) = if u.input_tokens + lus + ecrits > SEUIL_LONG { PRIX_LONG } else { PRIX };
    ((u.input_tokens as f64 + lus as f64 * 0.1 + ecrits as f64 * 1.25) * entree + u.output_tokens as f64 * sortie) / 1e6
        + recherches(u) as f64 * PRIX_RECHERCHE
}

fn noter(b: &Base, tache: &Tache, u: Option<&Usage>, cout: f64) -> Res<()> {
    let entree = u.map_or(0, |u| {
        u.input_tokens + u.cache_read_input_tokens.unwrap_or(0) + u.cache_creation_input_tokens.unwrap_or(0)
    });
    b.avec_ecriture(|db| {
        db.execute(
            "INSERT INTO ia_appels (le, tache, modele, jetons_entree, jetons_sortie, recherches, cout_usd)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                temps::maintenant(),
                tache.nom,
                MODELE,
                entree,
                u.map_or(0, |u| u.output_tokens),
                u.map_or(0, recherches),
                cout,
            ),
        )?;
        Ok(())
    })
}

fn traduire(e: CallError) -> Erreur {
    match e {
        CallError::Api(a) => match a.kind() {
            ApiErrorKind::Authentication | ApiErrorKind::PermissionDenied => Erreur::CleRefusee,
            ApiErrorKind::PaymentRequired => Erreur::CreditsEpuises,
            _ => Erreur::IaIndisponible(a.to_string()),
        },
        CallError::Connection(e) => Erreur::Reseau(e.to_string()),
        CallError::Timeout(e) => Erreur::Reseau(e.to_string()),
        autre => Erreur::IaIndisponible(autre.to_string()),
    }
}
