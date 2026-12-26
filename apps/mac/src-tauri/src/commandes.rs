//! Les seules demandes que l'interface peut adresser à Rust.

use crate::{
    Etat, agenda, avis,
    base::{self, Operation},
    claude, donnees,
    erreur::{Erreur, Res},
    ia, itineraire, originaux, sauvegarde, synchro, systeme,
};
use chrono::Local;
use serde_json::{Map, Value};
use std::path::Path;
use tauri::{
    AppHandle, Emitter, Manager, State,
    ipc::{InvokeBody, Request, Response},
};
use tauri_plugin_autostart::ManagerExt;

pub const MODIFIEES: &str = "donnees-modifiees";

type E<'a> = State<'a, Etat>;

#[tauri::command(async)]
pub fn base_lire(e: E, sql: String, parametres: Vec<Value>) -> Res<Vec<Map<String, Value>>> {
    e.base.lire(&sql, &parametres)
}

#[tauri::command(async)]
pub fn base_ecrire(app: AppHandle, e: E, operations: Vec<Operation>) -> Res<Vec<String>> {
    let ids = e.base.avec_ecriture(|db| base::ecrire(db, "app", &operations))?;
    let _ = app.emit(MODIFIEES, ());
    Ok(ids)
}

#[tauri::command(async)]
pub fn courbes_lire(e: E, sortie: String) -> Res<Response> {
    let c = e.base.blob("SELECT donnees FROM courbes WHERE sortie_id = ?", &sortie)?;
    c.map(Response::new).ok_or(Erreur::Introuvable(sortie))
}

/// Le fichier arrive en octets bruts, son nom dans l'en-tête `nom` (encodé pour une adresse web).
#[tauri::command(async)]
pub fn original_ranger(e: E, requete: Request<'_>) -> Res<originaux::Range> {
    let InvokeBody::Raw(contenu) = requete.body() else {
        return Err(Erreur::DemandeRefusee("fichier attendu".into()));
    };
    let nom = requete.headers().get("nom").and_then(|n| n.to_str().ok()).unwrap_or("fichier");
    originaux::ranger(&e.base, nom, contenu)
}

#[tauri::command(async)]
pub fn original_lire(e: E, empreinte: String) -> Res<Response> {
    originaux::lire(&e.base, &empreinte).map(Response::new)
}

#[tauri::command(async)]
pub fn sauvegarde_etat(e: E) -> Res<sauvegarde::Etat> {
    sauvegarde::etat(&e.base)
}

#[tauri::command(async)]
pub fn sauvegarde_phrase() -> Res<String> {
    sauvegarde::nouvelle_phrase()
}

#[tauri::command(async)]
pub fn sauvegarde_activer(e: E, phrase: String) -> Res<()> {
    sauvegarde::activer(&e.base, e.coffre.as_ref(), &phrase)?;
    sauvegarde::sauvegarder(&e.base, Local::now().date_naive())
}

#[tauri::command(async)]
pub fn sauvegarde_dossier(e: E, chemin: String) -> Res<()> {
    sauvegarde::choisir_dossier(&e.base, &chemin)
}

#[tauri::command(async)]
pub fn sauvegarde_maintenant(e: E) -> Res<()> {
    sauvegarde::sauvegarder(&e.base, Local::now().date_naive())
}

#[tauri::command(async)]
pub fn sauvegarde_essayer(e: E) -> Res<()> {
    sauvegarde::essayer(&e.base, e.coffre.as_ref())
}

#[tauri::command(async)]
pub fn sauvegarde_copies(e: E, dossier: Option<String>) -> Res<Vec<sauvegarde::Copie>> {
    sauvegarde::copies_connues(&e.base, dossier.as_deref())
}

#[tauri::command(async)]
pub fn sauvegarde_restaurer(app: AppHandle, e: E, fichier: String, phrase: String) -> Res<()> {
    sauvegarde::restaurer(&e.base, e.coffre.as_ref(), Path::new(&fichier), &phrase)?;
    let _ = app.emit(MODIFIEES, ());
    Ok(())
}

/// Rend le dossier créé dans Téléchargements, montré dans le Finder.
#[tauri::command(async)]
pub fn donnees_exporter(e: E) -> Res<String> {
    let d = donnees::exporter(&e.base, &donnees::telechargements()?, Local::now())?;
    montrer_dans_le_finder(&d);
    Ok(d.display().to_string())
}

/// Rend faux si Google n'a pas pu être prévenu.
#[tauri::command]
pub async fn donnees_supprimer(app: AppHandle, sauvegardes: bool) -> Res<bool> {
    en_fond(app, move |e| {
        // Une synchronisation ou une sauvegarde en cours réécrirait ce qui vient d'être effacé.
        let _passage = e.passage.lock().unwrap_or_else(|p| p.into_inner());
        donnees::supprimer(&e.base, e.coffre.as_ref(), &e.agenda, sauvegardes)
    })
    .await
}

/// Services pris en charge par cette version, connectés ou non.
#[tauri::command(async)]
pub fn connexions(e: E) -> Res<Vec<synchro::Connexion>> {
    e.connecteurs
        .iter()
        .map(|k| {
            Ok(synchro::lire(&e.base, k.service())?.unwrap_or_else(|| synchro::Connexion {
                service: k.service().into(),
                etat: "absente".into(),
                ..Default::default()
            }))
        })
        .collect()
}

#[tauri::command]
pub fn synchroniser(e: E) {
    e.reveiller();
}

/// Attend que la personne ait répondu dans son navigateur. Sans identifiants, reprend ceux du trousseau.
#[tauri::command]
pub async fn agenda_connecter(app: AppHandle, identifiants: Option<agenda::Identifiants>) -> Res<()> {
    en_fond(app, move |e| {
        e.agenda.connecter(&e.base, identifiants)?;
        e.reveiller();
        Ok(())
    })
    .await
}

#[tauri::command]
pub fn agenda_abandonner(e: E) {
    e.agenda.abandonner();
}

/// Rend faux si Google n'a pas pu être prévenu.
#[tauri::command]
pub async fn agenda_deconnecter(app: AppHandle) -> Res<bool> {
    en_fond(app, |e| e.agenda.deconnecter(&e.base)).await
}

#[tauri::command(async)]
pub fn avis_etat(e: E) -> Res<bool> {
    avis::actifs(&e.base)
}

/// Rend faux si macOS n'a pas donné son accord.
#[tauri::command]
pub async fn avis_regler(app: AppHandle, actif: bool) -> Res<bool> {
    en_fond(app, move |e| avis::regler(&e.base, actif)).await
}

/// N'émet pas `donnees-modifiees` : l'écran qui surveille se relancerait sans fin.
#[tauri::command(async)]
pub fn avis_envoyer(e: E, cle: String, titre: String, texte: String, vu: bool) -> Res<bool> {
    avis::envoyer(&e.base, &cle, &titre, &texte, vu, Local::now())
}

/// Une attente du réseau ne doit pas occuper les fils qui servent les écrans.
async fn en_fond<T: Send + 'static>(app: AppHandle, f: impl FnOnce(&Etat) -> Res<T> + Send + 'static) -> Res<T> {
    tauri::async_runtime::spawn_blocking(move || {
        let r = f(&app.state::<Etat>());
        let _ = app.emit(MODIFIEES, ());
        r
    })
    .await
    .unwrap_or_else(|e| Err(Erreur::ServiceInjoignable(e.to_string())))
}

#[tauri::command(async)]
pub fn systeme_etat(e: E) -> systeme::Systeme {
    let m = systeme::memoire();
    systeme::Systeme {
        version: env!("CARGO_PKG_VERSION"),
        disque_chiffre: systeme::disque_chiffre(),
        dossier: e.base.dossier().display().to_string(),
        memoire_mo: (!m.is_empty()).then(|| m.iter().map(|(_, v)| v).sum::<f64>() as u64),
    }
}

/// L'écran prévient quand la séance du jour est affichée. Rend le temps écoulé depuis le lancement.
#[tauri::command]
pub fn pret(app: AppHandle, e: E) -> u64 {
    let mut o = e.ouverture_ms.lock().unwrap_or_else(|p| p.into_inner());
    if o.is_none()
        && !crate::discret()
        && let Some(f) = app.get_webview_window("principale")
    {
        let _ = f.show();
    }
    *o.get_or_insert_with(|| u64::try_from(e.debut.elapsed().as_millis()).unwrap_or(u64::MAX))
}

/// Une ligne sous l'icône de la barre des menus, par exemple « Endurance facile, 45 min ».
#[tauri::command]
pub fn resume_du_jour(e: E, texte: String) {
    if let Some(l) = e.ligne_menu.lock().unwrap_or_else(|p| p.into_inner()).as_ref() {
        let _ = l.set_text(texte);
    }
}

/// Ouvre une page dans le navigateur de la personne. Jamais un fichier ni une autre app.
#[tauri::command(async)]
pub fn ouvrir_page(adresse: &str) -> Res<()> {
    if !adresse.starts_with("https://") {
        return Err(Erreur::ServiceInjoignable("adresse refusée".into()));
    }
    crate::agenda::ouvrir_navigateur(adresse)
}

/// Accorde la barre de titre et les menus à l'écran. Tout autre mot suit le Mac.
#[tauri::command]
pub fn apparence(app: AppHandle, choix: &str) {
    app.set_theme(match choix {
        "clair" => Some(tauri::Theme::Light),
        "sombre" => Some(tauri::Theme::Dark),
        _ => None,
    });
}

#[tauri::command(async)]
pub fn demarrage_auto(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command(async)]
pub fn regler_demarrage_auto(app: AppHandle, actif: bool) -> Res<()> {
    let a = app.autolaunch();
    if actif { a.enable() } else { a.disable() }.map_err(|e| Erreur::Fichier(std::io::Error::other(e.to_string())))
}

#[tauri::command(async)]
pub fn ia_etat(e: E) -> Res<ia::Etat> {
    ia::etat(&e.base, e.coffre.as_ref())
}

/// La clé entre par ici et ne ressort jamais.
#[tauri::command]
pub async fn ia_ranger_cle(e: E<'_>, cle: String) -> Res<()> {
    ia::ranger_cle(e.coffre.as_ref(), &cle).await
}

#[tauri::command(async)]
pub fn ia_oublier_cle(e: E) -> Res<()> {
    ia::oublier_cle(e.coffre.as_ref())
}

#[tauri::command(async)]
pub fn ia_regler_plafond(e: E, usd: f64) -> Res<()> {
    ia::regler_plafond(&e.base, usd)
}

#[tauri::command]
pub async fn course_chercher(e: E<'_>, demande: String) -> Res<Value> {
    let client = ia::client_range(e.coffre.as_ref())?;
    let _seul = e.ia.lock().await;
    ia::chercher(&e.base, &client, &demande, &Local::now().date_naive().to_string()).await
}

#[tauri::command]
pub async fn course_lire(e: E<'_>, course: String, quoi: ia::ALire) -> Res<ia::Lecture> {
    let client = ia::client_range(e.coffre.as_ref())?;
    let _seul = e.ia.lock().await;
    ia::lire(&e.base, &client, &course, &quoi).await
}

#[tauri::command(async)]
pub fn itineraire_etat(e: E) -> Res<itineraire::Etat> {
    e.itineraires.etat()
}

/// Répond quand tout est reçu. L'écran suit l'avancement avec `itineraire_etat`.
#[tauri::command]
pub async fn itineraire_telecharger(e: E<'_>, zones: Vec<String>) -> Res<()> {
    e.itineraires.telecharger(&zones).await
}

#[tauri::command]
pub fn itineraire_abandonner(e: E) {
    e.itineraires.abandonner();
}

#[tauri::command(async)]
pub fn itineraire_supprimer_zone(e: E, zone: String) -> Res<()> {
    e.itineraires.supprimer_zone(&zone)
}

#[tauri::command(async)]
pub fn itineraire_calculer(e: E, etapes: Vec<itineraire::Etape>, difficulte: u8) -> Res<itineraire::Calcul> {
    e.itineraires.calculer(&etapes, difficulte)
}

#[tauri::command]
pub async fn itineraire_altitudes(e: E<'_>, points: Vec<(f64, f64)>) -> Res<Vec<Option<f64>>> {
    e.itineraires.altitudes(&points).await
}

#[tauri::command]
pub async fn itineraire_lieux(e: E<'_>, demande: String) -> Res<Vec<itineraire::Lieu>> {
    e.itineraires.lieux(&demande).await
}

/// Copie une trace dans Téléchargements et la montre dans le Finder. Rend son chemin.
#[tauri::command(async)]
pub fn gpx_exporter(e: E, empreinte: String, nom: String) -> Res<String> {
    let f = donnees::exporter_gpx(&e.base, &donnees::telechargements()?, &empreinte, &nom)?;
    montrer_dans_le_finder(&f);
    Ok(f.display().to_string())
}

#[cfg_attr(not(target_os = "macos"), allow(unused_variables))]
fn montrer_dans_le_finder(f: &Path) {
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("/usr/bin/open").arg("-R").arg(f).status();
}

#[tauri::command]
pub async fn seance_composer(e: E<'_>, phrase: String) -> Res<Value> {
    let client = ia::client_range(e.coffre.as_ref())?;
    let _seul = e.ia.lock().await;
    ia::composer(&e.base, &client, &phrase).await
}

#[tauri::command(async)]
pub fn claude_etat(e: E) -> Res<claude::Etat> {
    claude::etat(&e.base)
}

/// Donne l'accès, puis ouvre l'extension dans l'app Claude, qui demande son propre accord.
#[tauri::command(async)]
pub fn claude_autoriser(app: AppHandle, e: E) -> Res<()> {
    claude::regler(&e.base, true)?;
    let _ = app.emit(MODIFIEES, ());
    claude::installer(e.base.dossier(), &std::env::current_exe()?)
}

#[tauri::command(async)]
pub fn claude_couper(app: AppHandle, e: E) -> Res<()> {
    claude::regler(&e.base, false)?;
    let _ = app.emit(MODIFIEES, ());
    Ok(())
}

#[tauri::command(async)]
pub fn claude_depots(e: E) -> Res<Vec<claude::Depot>> {
    claude::depots(e.base.dossier())
}

#[tauri::command(async)]
pub fn claude_retirer(app: AppHandle, e: E, id: String) -> Res<()> {
    claude::retirer(e.base.dossier(), &id)?;
    let _ = app.emit(MODIFIEES, ());
    Ok(())
}
