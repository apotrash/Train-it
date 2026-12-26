use serde::{Serialize, Serializer, ser::SerializeStruct};

/// Les erreurs portent un code stable, lu par les écrans, et un détail pour le journal.
#[derive(Debug, thiserror::Error)]
pub enum Erreur {
    #[error("la base de données ne peut pas être ouverte : {0}")]
    BaseIndisponible(String),
    #[error("la base vient d'une version plus récente de Train-it")]
    BasePlusRecente,
    #[error("demande refusée : {0}")]
    DemandeRefusee(String),
    #[error("cet élément existe déjà : {0}")]
    Doublon(String),
    #[error("introuvable : {0}")]
    Introuvable(String),
    #[error("la phrase de récupération ne correspond pas")]
    PhraseInvalide,
    #[error("la sauvegarde n'est pas activée")]
    SauvegardeInactive,
    #[error("le dossier de sauvegarde est introuvable : {0}")]
    DossierAbsent(String),
    #[error("sauvegarde illisible : {0}")]
    SauvegardeIllisible(String),
    #[error("trousseau : {0}")]
    Trousseau(String),
    #[error("aucune clé Claude")]
    CleAbsente,
    #[error("la clé Claude est refusée")]
    CleRefusee,
    #[error("le compte Claude n'a plus de crédits")]
    CreditsEpuises,
    #[error("le plafond de dépense du mois est atteint")]
    PlafondAtteint,
    #[error("réseau : {0}")]
    Reseau(String),
    #[error("service Claude : {0}")]
    IaIndisponible(String),
    #[error("réponse inexploitable : {0}")]
    ReponseInexploitable(String),
    #[error("aucune page du site n'a pu être lue")]
    SiteIllisible,
    #[error("PDF attendu, de 20 Mo au plus")]
    DocumentRefuse,
    #[error("identifiants refusés : {0}")]
    IdentifiantsRefuses(String),
    #[error("autorisation refusée : {0}")]
    AutorisationRefusee(String),
    #[error("connexion abandonnée")]
    ConnexionAbandonnee,
    #[error("aucune réponse dans le délai prévu")]
    ConnexionExpiree,
    #[error("service injoignable : {0}")]
    ServiceInjoignable(String),
    #[error("téléchargement abandonné")]
    TelechargementAbandonne,
    #[error("téléchargement abîmé : {0}")]
    TelechargementAbime(String),
    #[error("aucun chemin trouvé : {0}")]
    CheminIntrouvable(String),
    #[error("moteur de tracé : {0}")]
    MoteurEnPanne(String),
    #[error("l'app Claude ne s'est pas ouverte")]
    ClaudeAbsent,
    #[error("base : {0}")]
    Sql(rusqlite::Error),
    #[error("fichier : {0}")]
    Fichier(#[from] std::io::Error),
}

pub type Res<T> = Result<T, Erreur>;

impl Erreur {
    pub fn code(&self) -> &'static str {
        match self {
            Self::BaseIndisponible(_) => "base_indisponible",
            Self::BasePlusRecente => "base_plus_recente",
            Self::DemandeRefusee(_) => "demande_refusee",
            Self::Doublon(_) => "doublon",
            Self::Introuvable(_) => "introuvable",
            Self::PhraseInvalide => "phrase_invalide",
            Self::SauvegardeInactive => "sauvegarde_inactive",
            Self::DossierAbsent(_) => "dossier_absent",
            Self::SauvegardeIllisible(_) => "sauvegarde_illisible",
            Self::Trousseau(_) => "trousseau",
            Self::CleAbsente => "cle_absente",
            Self::CleRefusee => "cle_refusee",
            Self::CreditsEpuises => "credits_epuises",
            Self::PlafondAtteint => "plafond_atteint",
            Self::Reseau(_) => "reseau",
            Self::IaIndisponible(_) => "ia_indisponible",
            Self::ReponseInexploitable(_) => "reponse_inexploitable",
            Self::SiteIllisible => "site_illisible",
            Self::DocumentRefuse => "document_refuse",
            Self::IdentifiantsRefuses(_) => "identifiants_refuses",
            Self::AutorisationRefusee(_) => "autorisation_refusee",
            Self::ConnexionAbandonnee => "connexion_abandonnee",
            Self::ConnexionExpiree => "connexion_expiree",
            Self::ServiceInjoignable(_) => "service_injoignable",
            Self::TelechargementAbandonne => "telechargement_abandonne",
            Self::TelechargementAbime(_) => "telechargement_abime",
            Self::CheminIntrouvable(_) => "chemin_introuvable",
            Self::MoteurEnPanne(_) => "moteur_en_panne",
            Self::ClaudeAbsent => "claude_absent",
            Self::Sql(_) => "sql",
            Self::Fichier(_) => "fichier",
        }
    }
}

impl From<rusqlite::Error> for Erreur {
    fn from(e: rusqlite::Error) -> Self {
        match e.sqlite_error() {
            Some(s)
                if s.extended_code.get() == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE
                    || s.extended_code.get() == rusqlite::ffi::SQLITE_CONSTRAINT_PRIMARYKEY =>
            {
                Self::Doublon(e.to_string())
            }
            _ => Self::Sql(e),
        }
    }
}

impl Serialize for Erreur {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut o = s.serialize_struct("Erreur", 2)?;
        o.serialize_field("code", self.code())?;
        o.serialize_field("message", &self.to_string())?;
        o.end()
    }
}
