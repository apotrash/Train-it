mod agenda;
mod avis;
mod base;
mod claude;
mod coffre;
mod commandes;
mod donnees;
mod erreur;
mod ia;
mod itineraire;
mod originaux;
mod sauvegarde;
mod synchro;
mod systeme;
mod temps;

use base::Base;
use chrono::{Local, Utc};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime};
use synchro::{Connecteur, Raison};
use tauri::{
    AppHandle, Emitter, Manager, WindowEvent,
    image::Image,
    menu::{MenuBuilder, MenuItem, MenuItemBuilder},
    tray::TrayIconBuilder,
};

const PAS: Duration = Duration::from_secs(30);
const ENTRE_RELEVES: Duration = Duration::from_secs(600);

pub struct Etat {
    base: Base,
    coffre: Arc<dyn coffre::Coffre>,
    agenda: Arc<agenda::Agenda>,
    itineraires: itineraire::Itineraires,
    connecteurs: Vec<Arc<dyn Connecteur>>,
    debut: Instant,
    ouverture_ms: Mutex<Option<u64>>,
    ligne_menu: Mutex<Option<MenuItem<tauri::Wry>>>,
    demande: Mutex<bool>,
    signal: Condvar,
    /// Dépôts de Claude déjà signalés aux écrans.
    depots: Mutex<Vec<String>>,
    /// Tenu pendant chaque passage de la boucle.
    passage: Mutex<()>,
    /// Un seul appel à l'IA à la fois : le plafond est ainsi vérifié sur des dépenses à jour.
    ia: tauri::async_runtime::Mutex<()>,
}

impl Etat {
    fn reveiller(&self) {
        *self.demande.lock().unwrap_or_else(|e| e.into_inner()) = true;
        self.signal.notify_all();
    }

    /// Attend le prochain passage, ou une demande de la personne.
    fn attendre(&self) -> bool {
        let d = self.demande.lock().unwrap_or_else(|e| e.into_inner());
        let (mut d, _) = self.signal.wait_timeout_while(d, PAS, |d| !*d).unwrap_or_else(|e| e.into_inner());
        std::mem::take(&mut *d)
    }
}

fn argument(nom: &str) -> Option<String> {
    std::env::args().skip_while(|a| a != nom).nth(1)
}

pub fn repondre_a_claude() {
    let Some(dossier) = argument("--donnees") else {
        eprintln!("--donnees <dossier> attendu");
        std::process::exit(2);
    };
    if let Err(e) = tauri::async_runtime::block_on(claude::serveur::servir(dossier.into())) {
        eprintln!("Train-it : {e}");
        std::process::exit(1);
    }
}

pub fn lancer() {
    let debut = Instant::now();
    let app = tauri::Builder::default()
        // Un second lancement ramène la fenêtre au lieu d'ouvrir la base deux fois.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| montrer(app)))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all() - tauri_plugin_window_state::StateFlags::VISIBLE,
                )
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--discret"]),
        ))
        .invoke_handler(tauri::generate_handler![
            commandes::base_lire,
            commandes::base_ecrire,
            commandes::courbes_lire,
            commandes::original_ranger,
            commandes::original_lire,
            commandes::sauvegarde_etat,
            commandes::sauvegarde_phrase,
            commandes::sauvegarde_activer,
            commandes::sauvegarde_dossier,
            commandes::sauvegarde_maintenant,
            commandes::sauvegarde_essayer,
            commandes::sauvegarde_copies,
            commandes::sauvegarde_restaurer,
            commandes::donnees_exporter,
            commandes::donnees_supprimer,
            commandes::connexions,
            commandes::synchroniser,
            commandes::agenda_connecter,
            commandes::agenda_abandonner,
            commandes::agenda_deconnecter,
            commandes::avis_etat,
            commandes::avis_regler,
            commandes::avis_envoyer,
            commandes::systeme_etat,
            commandes::pret,
            commandes::demarrage_auto,
            commandes::regler_demarrage_auto,
            commandes::resume_du_jour,
            commandes::apparence,
            commandes::ouvrir_page,
            commandes::ia_etat,
            commandes::ia_ranger_cle,
            commandes::ia_oublier_cle,
            commandes::ia_regler_plafond,
            commandes::course_chercher,
            commandes::course_lire,
            commandes::itineraire_etat,
            commandes::itineraire_telecharger,
            commandes::itineraire_abandonner,
            commandes::itineraire_supprimer_zone,
            commandes::itineraire_calculer,
            commandes::itineraire_altitudes,
            commandes::itineraire_lieux,
            commandes::gpx_exporter,
            commandes::seance_composer,
            commandes::claude_etat,
            commandes::claude_autoriser,
            commandes::claude_couper,
            commandes::claude_depots,
            commandes::claude_retirer,
        ])
        .setup(move |app| {
            // --donnees <dossier> : essais sur une base à part, sans toucher à la vraie.
            let dossier = match argument("--donnees") {
                Some(d) => d.into(),
                None => app.path().app_data_dir()?,
            };
            let coffre = coffre::du_systeme();
            let agenda = Arc::new(agenda::Agenda::nouveau(coffre.clone(), agenda::Google::choisir()));
            let base = Base::ouvrir(&dossier)?;
            let etat = Etat {
                itineraires: itineraire::Itineraires::nouveau(&base, itineraire::Sources::choisir()),
                base,
                coffre,
                // Coros et Withings s'ajouteront ici, un par un.
                connecteurs: vec![agenda.clone()],
                agenda,
                debut,
                ouverture_ms: Mutex::new(None),
                ligne_menu: Mutex::new(None),
                demande: Mutex::new(false),
                signal: Condvar::new(),
                depots: Mutex::new(Vec::new()),
                passage: Mutex::new(()),
                ia: tauri::async_runtime::Mutex::new(()),
            };
            app.manage(etat);
            barre_des_menus(app.handle())?;
            montrer_malgre_tout(app.handle());
            let h = app.handle().clone();
            std::thread::Builder::new().name("synchro".into()).spawn(move || boucle(&h))?;
            Ok(())
        })
        .on_window_event(|f, e| {
            // Fermer la fenêtre n'arrête pas la synchronisation. « Quitter » l'arrête.
            match e {
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    let _ = f.hide();
                }
                // La personne revient de Claude : ce qu'il a déposé doit être là.
                WindowEvent::Focused(true) => signaler_depots(f.app_handle()),
                _ => {}
            }
        })
        .build(tauri::generate_context!())
        .expect("Train-it n'a pas pu démarrer");
    app.run(|app, e| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = e {
            montrer(app);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, e);
    });
}

/// Ouverture avec le Mac : seule l'icône de la barre des menus apparaît.
fn discret() -> bool {
    std::env::args().any(|a| a == "--discret")
}

/// La fenêtre s'affiche quand l'écran est prêt. S'il ne répond pas, mieux vaut la montrer quand même.
fn montrer_malgre_tout(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(4));
        let pret = app.state::<Etat>().ouverture_ms.lock().unwrap_or_else(|e| e.into_inner()).is_some();
        if !pret && !discret() {
            montrer(&app);
        }
    });
}

fn montrer(app: &AppHandle) {
    if let Some(f) = app.get_webview_window("principale") {
        let _ = f.show();
        let _ = f.unminimize();
        let _ = f.set_focus();
    }
}

fn barre_des_menus(app: &AppHandle) -> tauri::Result<()> {
    let jour = MenuItemBuilder::with_id("jour", "Train-it").enabled(false).build(app)?;
    let menu = MenuBuilder::new(app)
        .item(&jour)
        .separator()
        .text("ouvrir", "Ouvrir Train-it")
        .text("synchroniser", "Synchroniser")
        .separator()
        .text("quitter", "Quitter")
        .build()?;
    TrayIconBuilder::new()
        .icon_templated(Image::from_bytes(include_bytes!("../icons/barre.png"))?)
        .menu(&menu)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "ouvrir" => montrer(app),
            "synchroniser" => app.state::<Etat>().reveiller(),
            "quitter" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    *app.state::<Etat>().ligne_menu.lock().unwrap_or_else(|e| e.into_inner()) = Some(jour);
    Ok(())
}

/// Un passage toutes les 30 secondes regarde ce qui est dû. Au repos, il ne fait qu'une lecture.
fn boucle(app: &AppHandle) {
    let e = app.state::<Etat>();
    if let Err(x) = e.base.controler() {
        eprintln!("contrôle de la base : {x}");
        let _ = app.emit(commandes::MODIFIEES, ());
    }
    let mut raison = Raison::Reveil;
    let mut releve = Instant::now();
    loop {
        if releve.elapsed() >= ENTRE_RELEVES {
            releve = Instant::now();
            let _ = systeme::relever_memoire(e.base.dossier());
        }
        signaler_depots(app);
        let passage = e.passage.lock().unwrap_or_else(|p| p.into_inner());
        match synchro::passer(&e.base, &e.connecteurs, Utc::now(), raison) {
            Ok(faits) if !faits.is_empty() => drop(app.emit(commandes::MODIFIEES, ())),
            Ok(_) => {}
            Err(x) => eprintln!("synchronisation : {x}"),
        }
        sauvegarde_du_jour(app, &e);
        drop(passage);
        let mur = SystemTime::now();
        let demande = e.attendre();
        raison = if demande {
            Raison::Demande
        } else if synchro::mac_a_dormi(mur.elapsed().unwrap_or_default(), PAS) {
            Raison::Reveil
        } else {
            Raison::Horaire
        };
    }
}

/// Claude écrit depuis un autre programme : les écrans doivent être prévenus.
fn signaler_depots(app: &AppHandle) {
    let e = app.state::<Etat>();
    let noms = claude::noms_depots(e.base.dossier());
    let mut connus = e.depots.lock().unwrap_or_else(|p| p.into_inner());
    if *connus != noms {
        *connus = noms;
        let _ = app.emit(commandes::MODIFIEES, ());
    }
}

fn sauvegarde_du_jour(app: &AppHandle, e: &Etat) {
    let jour = Local::now().date_naive();
    let passer = || -> erreur::Res<bool> {
        if !sauvegarde::due(&e.base, jour)? {
            return Ok(false);
        }
        sauvegarde::sauvegarder(&e.base, jour)?;
        if sauvegarde::essai_du(&e.base)? {
            sauvegarde::essayer(&e.base, e.coffre.as_ref())?;
        }
        Ok(true)
    };
    match passer() {
        Ok(true) => drop(app.emit(commandes::MODIFIEES, ())),
        Ok(false) => {}
        Err(x) => eprintln!("sauvegarde : {x}"),
    }
}
