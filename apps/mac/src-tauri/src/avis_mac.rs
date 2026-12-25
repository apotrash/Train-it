//! `UNUserNotificationCenter` : l'ancienne interface, utilisée par le module de Tauri, n'affiche plus rien.

use crate::erreur::{Erreur, Res};
use block2::RcBlock;
use objc2::runtime::Bool;
use objc2_foundation::{NSBundle, NSError, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNMutableNotificationContent, UNNotificationRequest, UNUserNotificationCenter,
};
use std::{sync::mpsc, time::Duration};

/// Hors d'une app installée, macOS arrête le programme au lieu de rendre une erreur.
fn centre() -> Res<objc2::rc::Retained<UNUserNotificationCenter>> {
    if NSBundle::mainBundle().bundleIdentifier().is_none() {
        return Err(Erreur::ServiceInjoignable("app non installée".into()));
    }
    Ok(UNUserNotificationCenter::currentNotificationCenter())
}

/// Affiche la question de macOS la première fois. Rend faux si la personne a refusé.
pub fn autoriser() -> Res<bool> {
    let (tx, rx) = mpsc::channel();
    let suite = RcBlock::new(move |accord: Bool, _: *mut NSError| {
        let _ = tx.send(accord.as_bool());
    });
    centre()?.requestAuthorizationWithOptions_completionHandler(UNAuthorizationOptions::Alert, &suite);
    Ok(rx.recv_timeout(Duration::from_secs(120)).unwrap_or(false))
}

pub fn montrer(cle: &str, titre: &str, texte: &str) -> Res<()> {
    let contenu = UNMutableNotificationContent::new();
    contenu.setTitle(&NSString::from_str(titre));
    contenu.setBody(&NSString::from_str(texte));
    let demande =
        UNNotificationRequest::requestWithIdentifier_content_trigger(&NSString::from_str(cle), &contenu, None);
    let (tx, rx) = mpsc::channel();
    let suite = RcBlock::new(move |e: *mut NSError| {
        // SAFETY : macOS donne une erreur valable pendant l'appel, ou un pointeur nul.
        let _ = tx.send(unsafe { e.as_ref() }.map(|e| e.localizedDescription().to_string()));
    });
    centre()?.addNotificationRequest_withCompletionHandler(&demande, Some(&suite));
    match rx.recv_timeout(Duration::from_secs(10)) {
        Ok(None) => Ok(()),
        Ok(Some(e)) => Err(Erreur::ServiceInjoignable(e)),
        Err(_) => Err(Erreur::ServiceInjoignable("macOS ne répond pas".into())),
    }
}
