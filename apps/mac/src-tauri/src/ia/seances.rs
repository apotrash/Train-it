//! Une phrase devient une séance à relire. L'IA ne reçoit que cette phrase.

use super::{Tache, demander};
use crate::{
    base::Base,
    erreur::{Erreur, Res},
};
use anthropic::{
    Client,
    types::messages::{MessageCreateParams, MessageParam},
};
use serde_json::Value;

const JETONS_MAX: i64 = 4_000;
const PHRASE_MAX: usize = 1_000;
const COMPOSER: Tache = Tache { nom: "composer_seance", reserve_usd: 0.01, schema: include_str!("seance.json") };

const CONSIGNE: &str = "Tu traduis une phrase en séance de course à pied ou de trail, découpée en blocs, pour une app \
de préparation. Règles :\n\
- Garde exactement les durées, répétitions et cibles demandées. N'ajoute ni volume ni intensité.\n\
- Une durée totale donnée comprend tout : échauffement, répétitions, récupérations et retour au calme. Sans durée \
totale, ajoute 15 minutes d'échauffement et 5 minutes de retour au calme autour des efforts durs, et rien d'autre.\n\
- Sans récupération précisée, prends la durée de l'effort, avec 60 secondes au moins.\n\
- Effort sur 10 : facile 2 à 4, sortie longue 3 à 5, marche en montée 4 à 6, seuil et côtes 6 à 8, \
renforcement 3 à 6. Une cible de FC ou d'allure n'est remplie que si la phrase la donne.\n\
- Une séance facile avec quelques côtes courtes est de type cotes.\n\
- Si la phrase ne décrit pas une séance, mets `comprise` à faux et rends une liste de blocs vide.";

pub async fn composer(b: &Base, c: &Client, phrase: &str) -> Res<Value> {
    let phrase = phrase.trim();
    if phrase.is_empty() || phrase.chars().count() > PHRASE_MAX {
        return Err(Erreur::DemandeRefusee("phrase vide ou trop longue".into()));
    }
    let params = MessageCreateParams::new(super::MODELE, [MessageParam::user(phrase)], JETONS_MAX).system(CONSIGNE);
    Ok(demander(b, c, &COMPOSER, params).await?.donnees)
}
