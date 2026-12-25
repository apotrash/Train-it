use serde::Serialize;

#[derive(Serialize)]
pub struct Systeme {
    pub version: &'static str,
    /// Absent quand l'information n'existe pas (hors Mac).
    pub disque_chiffre: Option<bool>,
    pub dossier: String,
    /// Absente hors Mac.
    pub memoire_mo: Option<u64>,
}

pub fn disque_chiffre() -> Option<bool> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let s = std::process::Command::new("/usr/bin/fdesetup").arg("status").output().ok()?;
    let t = String::from_utf8_lossy(&s.stdout).into_owned();
    if t.contains("FileVault is On") {
        Some(true)
    } else if t.contains("FileVault is Off") {
        Some(false)
    } else {
        None
    }
}

/// Mémoire occupée par l'app et ses processus WebKit, en Mo. Vide hors Mac.
#[cfg(target_os = "macos")]
pub fn memoire() -> Vec<(String, f64)> {
    use std::mem::{size_of, zeroed};
    unsafe extern "C" {
        // Fonction de libSystem : relie un processus WebKit à l'app qui l'a demandé.
        fn responsibility_get_pid_responsible_for_pid(pid: i32) -> i32;
    }
    // SAFETY : chaque tampon est à nous et sa taille est donnée à l'appel.
    unsafe {
        let moi = libc::getpid();
        let mut pids = vec![0i32; 16_384];
        let place = (pids.len() * size_of::<i32>()) as i32;
        let n = libc::proc_listallpids(pids.as_mut_ptr().cast(), place).max(0) as usize;
        pids.truncate(n);
        pids.into_iter()
            .filter(|&p| p > 0 && (p == moi || responsibility_get_pid_responsible_for_pid(p) == moi))
            .filter_map(|p| {
                let mut r: libc::rusage_info_v4 = zeroed();
                if libc::proc_pid_rusage(p, libc::RUSAGE_INFO_V4, (&raw mut r).cast()) != 0 {
                    return None;
                }
                let mut nom = [0u8; 256];
                let l = libc::proc_name(p, nom.as_mut_ptr().cast(), 256).max(0) as usize;
                Some((String::from_utf8_lossy(&nom[..l]).into_owned(), r.ri_phys_footprint as f64 / 1_048_576.0))
            })
            .collect()
    }
}

#[cfg(not(target_os = "macos"))]
pub fn memoire() -> Vec<(String, f64)> {
    Vec::new()
}

const LIGNES_GARDEES: usize = 5000;

/// Ajoute une ligne au relevé `memoire.csv`, gardé sur ce Mac, pour suivre la mémoire sur la durée.
pub fn relever_memoire(dossier: &std::path::Path) -> std::io::Result<()> {
    use std::fmt::Write;
    let m = memoire();
    if m.is_empty() {
        return Ok(());
    }
    let chemin = dossier.join("memoire.csv");
    let ancien = std::fs::read_to_string(&chemin).unwrap_or_default();
    let mut lignes: Vec<&str> = ancien.lines().skip(1).collect();
    lignes.drain(..lignes.len().saturating_sub(LIGNES_GARDEES - 1));
    let mut texte = String::from("instant;total_mo;detail\n");
    for l in lignes {
        let _ = writeln!(texte, "{l}");
    }
    let detail: Vec<String> = m.iter().map(|(n, v)| format!("{n} {v:.0}")).collect();
    let total: f64 = m.iter().map(|(_, v)| v).sum();
    let _ = writeln!(texte, "{};{total:.0};{}", crate::temps::maintenant(), detail.join(", "));
    std::fs::write(chemin, texte)
}
