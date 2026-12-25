//! Clés et mots de passe : trousseau macOS, jamais la base ni un fichier.

use crate::erreur::Res;

pub trait Coffre: Send + Sync {
    fn lire(&self, cle: &str) -> Res<Option<String>>;
    fn ranger(&self, cle: &str, secret: &str) -> Res<()>;
    /// Sans erreur si la clé n'existe pas.
    fn effacer(&self, cle: &str) -> Res<()>;
}

#[cfg(target_os = "macos")]
pub struct Trousseau;

#[cfg(target_os = "macos")]
impl Trousseau {
    const SERVICE: &str = "local.trainit.mac";
    const ABSENT: i32 = -25300; // errSecItemNotFound
}

#[cfg(target_os = "macos")]
impl Coffre for Trousseau {
    fn lire(&self, cle: &str) -> Res<Option<String>> {
        use crate::erreur::Erreur;
        match security_framework::passwords::get_generic_password(Self::SERVICE, cle) {
            Ok(o) => String::from_utf8(o).map(Some).map_err(|_| Erreur::Trousseau("contenu illisible".into())),
            Err(e) if e.code() == Self::ABSENT => Ok(None),
            Err(e) => Err(Erreur::Trousseau(e.to_string())),
        }
    }

    fn ranger(&self, cle: &str, secret: &str) -> Res<()> {
        security_framework::passwords::set_generic_password(Self::SERVICE, cle, secret.as_bytes())
            .map_err(|e| crate::erreur::Erreur::Trousseau(e.to_string()))
    }

    fn effacer(&self, cle: &str) -> Res<()> {
        match security_framework::passwords::delete_generic_password(Self::SERVICE, cle) {
            Err(e) if e.code() != Self::ABSENT => Err(crate::erreur::Erreur::Trousseau(e.to_string())),
            _ => Ok(()),
        }
    }
}

/// Pour les tests et le développement hors Mac : tout s'efface à la fermeture.
#[cfg(any(test, not(target_os = "macos")))]
#[derive(Default)]
pub struct Memoire(std::sync::Mutex<std::collections::HashMap<String, String>>);

#[cfg(any(test, not(target_os = "macos")))]
impl Coffre for Memoire {
    fn lire(&self, cle: &str) -> Res<Option<String>> {
        Ok(self.0.lock().unwrap().get(cle).cloned())
    }

    fn ranger(&self, cle: &str, secret: &str) -> Res<()> {
        self.0.lock().unwrap().insert(cle.into(), secret.into());
        Ok(())
    }

    fn effacer(&self, cle: &str) -> Res<()> {
        self.0.lock().unwrap().remove(cle);
        Ok(())
    }
}

pub fn du_systeme() -> std::sync::Arc<dyn Coffre> {
    #[cfg(target_os = "macos")]
    return std::sync::Arc::new(Trousseau);
    #[cfg(not(target_os = "macos"))]
    std::sync::Arc::new(Memoire::default())
}
