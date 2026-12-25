//! Notifications du Mac. Deux par jour au plus, jamais la nuit, jamais deux fois la même.

use crate::{base::Base, erreur::Res};
use chrono::{DateTime, Duration, Local, NaiveDate, Timelike};
use serde::{Deserialize, Serialize};

const ACTIFS: &str = "avis_actifs";
const JOURNAL: &str = "avis_journal";
const PAR_JOUR: usize = 2;
const HEURES: std::ops::Range<u32> = 8..21;
const MEMOIRE_J: i64 = 30;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Note {
    jour: NaiveDate,
    cle: String,
    /// Faux si la personne l'a vu dans l'app : il ne compte pas dans les deux du jour.
    envoye: bool,
}

pub fn actifs(b: &Base) -> Res<bool> {
    Ok(b.reglage_local(ACTIFS)?.as_deref() == Some("oui"))
}

/// Activer demande l'accord de macOS. Rend l'état obtenu.
pub fn regler(b: &Base, actif: bool) -> Res<bool> {
    let ok = actif && systeme::autoriser()?;
    b.regler_local(ACTIFS, if ok { "oui" } else { "non" })?;
    Ok(ok)
}

fn permis(journal: &[Note], cle: &str, t: DateTime<Local>) -> bool {
    HEURES.contains(&t.hour())
        && journal.iter().all(|n| n.cle != cle)
        && journal.iter().filter(|n| n.envoye && n.jour == t.date_naive()).count() < PAR_JOUR
}

/// Rend vrai si l'avis est parti. Refusé pour l'heure ou le nombre, il pourra être proposé plus tard.
pub fn envoyer(b: &Base, cle: &str, titre: &str, texte: &str, vu: bool, t: DateTime<Local>) -> Res<bool> {
    if !actifs(b)? {
        return Ok(false);
    }
    let jour = t.date_naive();
    let mut journal: Vec<Note> =
        b.reglage_local(JOURNAL)?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let connu = journal.iter().any(|n| n.cle == cle);
    let envoye = !vu && permis(&journal, cle, t);
    if connu || !(vu || envoye) {
        return Ok(false);
    }
    if envoye {
        systeme::montrer(cle, titre, texte)?;
    }
    journal.retain(|n| n.jour > jour - Duration::days(MEMOIRE_J));
    journal.push(Note { jour, cle: cle.into(), envoye });
    b.regler_local(JOURNAL, &serde_json::to_string(&journal).map_err(std::io::Error::other)?)?;
    Ok(envoye)
}

#[cfg(target_os = "macos")]
#[path = "avis_mac.rs"]
mod systeme;

/// Hors Mac (développement et tests), rien ne s'affiche.
#[cfg(not(target_os = "macos"))]
mod systeme {
    use crate::erreur::Res;
    pub fn autoriser() -> Res<bool> {
        Ok(true)
    }
    pub fn montrer(_: &str, _: &str, _: &str) -> Res<()> {
        Ok(())
    }
}

#[cfg(all(test, not(target_os = "macos")))]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn deux_par_jour_jamais_la_nuit_ni_deux_fois() {
        let d = tempfile::tempdir().unwrap();
        let b = Base::ouvrir(d.path()).unwrap();
        let t = |jour, h| Local.with_ymd_and_hms(2027, 1, jour, h, 0, 0).unwrap();
        let envoyer = |cle, vu, t| envoyer(&b, cle, "Titre", "Texte", vu, t).unwrap();

        assert!(!envoyer("a", false, t(4, 9)), "rien sans accord");
        assert!(regler(&b, true).unwrap());
        assert!(!envoyer("a", false, t(4, 7)) && !envoyer("a", false, t(4, 21)));
        assert!(envoyer("a", false, t(4, 8)), "refusé la nuit, il part le matin");
        assert!(!envoyer("a", false, t(4, 9)) && !envoyer("a", false, t(5, 9)));
        assert!(!envoyer("vu", true, t(4, 9)) && !envoyer("vu", false, t(5, 9)));
        assert!(envoyer("b", false, t(4, 20)), "un avis vu dans l'app ne compte pas");
        assert!(!envoyer("c", false, t(4, 20)));
        assert!(envoyer("c", false, t(5, 8)), "le troisième attend le lendemain");
        assert!(!regler(&b, false).unwrap());
        assert!(!envoyer("d", false, t(6, 9)));
    }
}
