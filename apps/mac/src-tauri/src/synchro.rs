//! Moteur de synchronisation. Il décide quand appeler un service ; il ne connaît aucun service.
//! Chaque connecteur (Coros, Withings, agenda) implémente `Connecteur` et peut être remplacé seul.

use crate::{base::Base, erreur::Res, temps};
use chrono::{DateTime, Duration, Utc};
use rusqlite::OptionalExtension;
use serde::Serialize;
use std::sync::Arc;

#[derive(Debug, Clone)]
pub enum Panne {
    /// Le service ne répond pas : on réessaie, de plus en plus rarement.
    Passagere(String),
    /// Il faut se reconnecter : on arrête les essais pour ce service seulement.
    Autorisation,
    /// Le service répond autrement que prévu. Réessayer souvent n'aiderait pas.
    Format(String),
}

pub trait Connecteur: Send + Sync {
    fn service(&self) -> &'static str;
    /// Rattrape ce qui manque depuis la dernière réussite. Doit pouvoir être rejoué sans créer de doublon.
    fn synchroniser(&self, base: &Base, depuis: Option<DateTime<Utc>>) -> Result<(), Panne>;
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Raison {
    Horaire,
    /// Ouverture de l'app ou réveil du Mac : on vérifie tout de suite.
    Reveil,
    /// Bouton « Réessayer » ou nouvelle connexion.
    Demande,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct Connexion {
    pub service: String,
    pub etat: String,
    pub derniere_reussite: Option<String>,
    pub derniere_tentative: Option<String>,
    pub prochaine: Option<String>,
    pub echecs: i64,
    pub message: Option<String>,
}

const ENTRE_DEUX: Duration = Duration::hours(1);
const ATTENTES_MIN: [i64; 6] = [1, 5, 15, 60, 180, 360];
/// Avant ce nombre d'échecs, la panne reste discrète : le réseau revient souvent seul.
const ECHECS_AVANT_ALERTE: i64 = 3;

pub fn est_due(c: &Connexion, maintenant: DateTime<Utc>, raison: Raison) -> bool {
    match raison {
        Raison::Demande => true,
        _ if c.etat == "autorisation_expiree" => false,
        Raison::Reveil => true,
        Raison::Horaire => c.prochaine.as_deref().and_then(temps::lire).is_none_or(|p| p <= maintenant),
    }
}

pub fn apres(c: &Connexion, resultat: &Result<(), Panne>, maintenant: DateTime<Utc>) -> Connexion {
    let mut n = Connexion { derniere_tentative: Some(temps::iso(maintenant)), ..c.clone() };
    match resultat {
        Ok(()) => {
            n.etat = "active".into();
            n.derniere_reussite = n.derniere_tentative.clone();
            n.prochaine = Some(temps::iso(maintenant + ENTRE_DEUX));
            n.echecs = 0;
            n.message = None;
        }
        Err(Panne::Autorisation) => {
            n.etat = "autorisation_expiree".into();
            n.prochaine = None;
            n.echecs += 1;
            n.message = None;
        }
        Err(Panne::Passagere(m)) => {
            let rang = usize::try_from(c.echecs).unwrap_or(0).min(ATTENTES_MIN.len() - 1);
            n.echecs += 1;
            n.etat = if n.echecs >= ECHECS_AVANT_ALERTE { "en_erreur" } else { "active" }.into();
            n.prochaine = Some(temps::iso(maintenant + Duration::minutes(ATTENTES_MIN[rang])));
            n.message = Some(m.clone());
        }
        Err(Panne::Format(m)) => {
            n.echecs += 1;
            n.etat = "en_erreur".into();
            n.prochaine = Some(temps::iso(maintenant + Duration::hours(6)));
            n.message = Some(m.clone());
        }
    }
    n
}

pub fn lire(b: &Base, service: &str) -> Res<Option<Connexion>> {
    b.avec_ecriture(|db| {
        Ok(db
            .query_row(
                "SELECT service, etat, derniere_reussite, derniere_tentative, prochaine, echecs, message
                 FROM connexions WHERE service = ?",
                [service],
                |l| {
                    Ok(Connexion {
                        service: l.get(0)?,
                        etat: l.get(1)?,
                        derniere_reussite: l.get(2)?,
                        derniere_tentative: l.get(3)?,
                        prochaine: l.get(4)?,
                        echecs: l.get(5)?,
                        message: l.get(6)?,
                    })
                },
            )
            .optional()?)
    })
}

/// Un service déconnecté pendant l'appel n'a plus de ligne : elle ne doit pas revenir.
fn noter(b: &Base, c: &Connexion) -> Res<()> {
    b.avec_ecriture(|db| {
        db.execute(
            "UPDATE connexions SET etat = ?2, derniere_reussite = ?3, derniere_tentative = ?4, prochaine = ?5,
             echecs = ?6, message = ?7 WHERE service = ?1",
            (&c.service, &c.etat, &c.derniere_reussite, &c.derniere_tentative, &c.prochaine, c.echecs, &c.message),
        )?;
        Ok(())
    })
}

/// La personne vient d'autoriser ce service.
pub fn autoriser(b: &Base, service: &str) -> Res<()> {
    b.avec_ecriture(|db| {
        db.execute(
            "INSERT INTO connexions (service, etat) VALUES (?, 'active') ON CONFLICT (service)
             DO UPDATE SET etat = 'active', prochaine = NULL, echecs = 0, message = NULL",
            [service],
        )?;
        Ok(())
    })
}

/// Fait passer les services dus. Une panne de l'un n'empêche jamais les autres.
/// Rend les services appelés.
pub fn passer(
    b: &Base,
    connecteurs: &[Arc<dyn Connecteur>],
    maintenant: DateTime<Utc>,
    raison: Raison,
) -> Res<Vec<String>> {
    let mut faits = Vec::new();
    for k in connecteurs {
        // Un service jamais connecté n'a pas de ligne : il attend l'autorisation de la personne.
        let Some(c) = lire(b, k.service())? else {
            continue;
        };
        if !est_due(&c, maintenant, raison) {
            continue;
        }
        let depuis = c.derniere_reussite.as_deref().and_then(temps::lire);
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| k.synchroniser(b, depuis)))
            .unwrap_or_else(|_| Err(Panne::Format("arrêt inattendu du connecteur".into())));
        noter(b, &apres(&c, &r, maintenant))?;
        faits.push(c.service);
    }
    Ok(faits)
}

/// L'horloge murale avance pendant la veille, pas le compteur de la boucle.
pub fn mac_a_dormi(ecoule_mur: std::time::Duration, attendu: std::time::Duration) -> bool {
    ecoule_mur > attendu + std::time::Duration::from_secs(60)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    struct Faux(&'static str, Mutex<Vec<Result<(), Panne>>>);
    impl Connecteur for Faux {
        fn service(&self) -> &'static str {
            self.0
        }
        fn synchroniser(&self, _: &Base, _: Option<DateTime<Utc>>) -> Result<(), Panne> {
            self.1.lock().unwrap().pop().expect("appel imprévu")
        }
    }

    fn t(min: i64) -> DateTime<Utc> {
        temps::lire("2027-01-04T06:00:00Z").unwrap() + Duration::minutes(min)
    }

    #[test]
    fn une_panne_espace_les_essais_sans_gener_les_autres() {
        let d = tempfile::tempdir().unwrap();
        let b = Base::ouvrir(d.path()).unwrap();
        let panne = || Err(Panne::Passagere("coupure".into()));
        let k: Vec<Arc<dyn Connecteur>> = vec![
            Arc::new(Faux("a", Mutex::new(vec![Ok(()), panne(), panne(), panne()]))),
            Arc::new(Faux("b", Mutex::new(vec![Ok(())]))),
            Arc::new(Faux("jamais_connecte", Mutex::new(vec![]))),
        ];
        for s in ["a", "b"] {
            autoriser(&b, s).unwrap();
        }
        assert_eq!(passer(&b, &k, t(0), Raison::Reveil).unwrap(), ["a", "b"]);
        assert!(passer(&b, &k, t(0), Raison::Horaire).unwrap().is_empty());
        assert_eq!(passer(&b, &k, t(1), Raison::Horaire).unwrap(), ["a"]);
        assert_eq!(lire(&b, "a").unwrap().unwrap().etat, "active", "deux échecs restent discrets");
        assert_eq!(passer(&b, &k, t(6), Raison::Horaire).unwrap(), ["a"]);
        let c = lire(&b, "a").unwrap().unwrap();
        assert_eq!((c.etat.as_str(), c.echecs, c.derniere_reussite.is_none()), ("en_erreur", 3, true));
        assert_eq!(passer(&b, &k, t(21), Raison::Horaire).unwrap(), ["a"]);
        let c = lire(&b, "a").unwrap().unwrap();
        assert_eq!((c.etat.as_str(), c.echecs, c.message), ("active", 0, None));
    }

    #[test]
    fn une_autorisation_expiree_attend_la_personne() {
        let c = Connexion { service: "a".into(), etat: "active".into(), ..Default::default() };
        let c = apres(&c, &Err(Panne::Autorisation), t(0));
        assert!(!est_due(&c, t(600), Raison::Horaire));
        assert!(!est_due(&c, t(600), Raison::Reveil));
        assert!(est_due(&c, t(600), Raison::Demande));
    }

    #[test]
    fn un_service_deconnecte_pendant_l_appel_ne_revient_pas() {
        let d = tempfile::tempdir().unwrap();
        let b = Base::ouvrir(d.path()).unwrap();
        noter(&b, &Connexion { service: "a".into(), etat: "active".into(), ..Default::default() }).unwrap();
        assert_eq!(lire(&b, "a").unwrap(), None);
    }

    #[test]
    fn repere_la_veille_du_mac() {
        let s = std::time::Duration::from_secs;
        assert!(!mac_a_dormi(s(31), s(30)));
        assert!(mac_a_dormi(s(3600), s(30)));
    }
}
