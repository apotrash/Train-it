use super::*;
use std::{
    io::{BufRead, BufReader, Read},
    net::TcpListener,
};
use tauri::async_runtime::block_on;

/// Sert `reponse(chemin, corps)` jusqu'à la fin du test. Rend l'adresse.
fn serveur(reponse: impl Fn(&str, &str) -> Option<Vec<u8>> + Send + 'static) -> String {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let adresse = format!("http://{}", l.local_addr().unwrap());
    std::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = s.unwrap();
            let mut lecteur = BufReader::new(s.try_clone().unwrap());
            let (mut premiere, mut taille) = (String::new(), 0);
            lecteur.read_line(&mut premiere).unwrap();
            loop {
                let mut l = String::new();
                if lecteur.read_line(&mut l).unwrap() <= 2 {
                    break;
                }
                if let Some(n) = l.to_ascii_lowercase().strip_prefix("content-length:") {
                    taille = n.trim().parse().unwrap();
                }
            }
            let mut corps = vec![0; taille];
            lecteur.read_exact(&mut corps).unwrap();
            let chemin = premiere.split(' ').nth(1).unwrap();
            let (statut, r) = match reponse(chemin, std::str::from_utf8(&corps).unwrap()) {
                Some(r) => ("200 OK", r),
                None => ("404 Not Found", vec![]),
            };
            write!(s, "HTTP/1.1 {statut}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", r.len()).unwrap();
            let _ = s.write_all(&r);
        }
    });
    adresse
}

/// Archive du moteur dont le programme Java est remplacé par ce script.
fn archive(script: &str) -> Vec<u8> {
    use std::os::unix::fs::PermissionsExt;
    let d = tempfile::tempdir().unwrap();
    let f = d.path().join("faux-java");
    std::fs::write(&f, format!("#!/bin/sh\n{script}\n")).unwrap();
    std::fs::set_permissions(&f, std::fs::Permissions::from_mode(0o755)).unwrap();
    Command::new("tar").args(["-czf", "-", "-C"]).arg(d.path()).arg("faux-java").output().unwrap().stdout
}

fn sur(d: &Path, adresse: &str) -> Itineraires {
    Itineraires::nouveau(&Base::ouvrir(d).unwrap(), Sources::fausses(adresse))
}
fn etape(lat: f64, lon: f64) -> Etape {
    Etape { lat, lon, droit: false }
}

const GPX: &str = r#"printf 'Content-type: text/plain\n\n<gpx>\n<trkpt lon="2.1" lat="48.1"><ele>100.5</ele></trkpt>\n<trkpt lon="2.2" lat="48.2"></trkpt>\n'"#;

#[test]
fn les_zones_suivent_le_decoupage_de_brouter() {
    assert_eq!(zone_de(48.4, 2.6), "E0_N45");
    assert_eq!(zone_de(46.6, 6.1), "E5_N45");
    assert_eq!(zone_de(43.3, -1.5), "W5_N40");
    assert_eq!(zone_de(-21.1, 55.5), "E55_S25");
    assert_eq!(zone_de(45.0, 5.0), "E5_N45");
    for bonne in ["E0_N45", "W5_N40", "E175_S25"] {
        assert!(nom_de_zone(bonne), "{bonne}");
    }
    for fausse in ["", "E0", "../E0_N45", "E0_N45/..", "E3_N45", "E+5_N45", "E0_N-45", "E200_N45", "X0_N45"] {
        assert!(!nom_de_zone(fausse), "{fausse}");
    }
}

#[test]
fn les_troncons_droits_portent_le_numero_de_leur_depart() {
    let mut e = vec![etape(48.1, 2.1), etape(48.2, 2.2), etape(48.3, 2.3)];
    assert!(!demande(&e, 4).contains("straight"));
    e[2].droit = true;
    let d = demande(&e, 1);
    assert!(d.ends_with("SAC_scale_limit=1&profile:SAC_scale_preferred=1&straight=1"), "{d}");
    assert!(d.starts_with("lonlats=2.100000,48.100000|2.200000,48.200000|2.300000,48.300000&"));
}

#[test]
fn installe_puis_calcule_et_dit_quelle_zone_manque() {
    let d = tempfile::tempdir().unwrap();
    let a = serveur(|c, _| match c {
        "/moteur.tgz" => Some(archive(GPX)),
        "/zones/E0_N45.rd5" => Some(vec![1; 5000]),
        _ => None,
    });
    let i = sur(d.path(), &a);
    let e = [etape(48.1, 2.1), etape(48.2, 2.2)];
    let c = i.calculer(&e, 4).unwrap();
    assert_eq!((c.points.len(), c.manquantes), (0, vec!["E0_N45".to_string()]));

    block_on(i.telecharger(&["E0_N45".into()])).unwrap();
    let etat = i.etat().unwrap();
    assert!(etat.moteur && etat.en_cours.is_none());
    assert_eq!((etat.zones[0].nom.as_str(), etat.zones[0].octets), ("E0_N45", 5000));
    assert_eq!(i.calculer(&e, 4).unwrap().points, [(2.1, 48.1, Some(100.5)), (2.2, 48.2, None)]);

    // Une mise à jour manquée laisse la zone en place, et la place libre pour un nouvel essai.
    assert_eq!(block_on(i.telecharger(&["E5_N45".into()])).unwrap_err().code(), "introuvable");
    assert_eq!(i.etat().unwrap().zones.len(), 1);
    assert_eq!(block_on(i.telecharger(&["../x".into()])).unwrap_err().code(), "demande_refusee");
    i.supprimer_zone("E0_N45").unwrap();
    assert!(i.etat().unwrap().zones.is_empty());
}

#[test]
fn les_refus_du_moteur_se_disent() {
    let essai = |script: &'static str| {
        let d = tempfile::tempdir().unwrap();
        let a = serveur(move |c, _| Some(if c == "/moteur.tgz" { archive(script) } else { vec![1] }));
        let i = sur(d.path(), &a);
        block_on(i.telecharger(&["E0_N45".into()])).unwrap();
        i.calculer(&[etape(48.1, 2.1), etape(48.2, 2.2)], 4)
    };
    let voisine = essai("printf 'Content-type: text/plain\\n\\ndatafile E5_N45.rd5 not found\\n'").unwrap();
    assert_eq!(voisine.manquantes, ["E5_N45"]);
    let ile = essai("printf 'Content-type: text/plain\\n\\ntarget island detected for section 0\\n'").unwrap_err();
    assert_eq!((ile.code(), ile.to_string().contains("section 0")), ("chemin_introuvable", true));
    assert_eq!(essai("exit 3").unwrap_err().code(), "moteur_en_panne");
}

#[test]
fn un_moteur_different_de_celui_attendu_est_refuse() {
    let d = tempfile::tempdir().unwrap();
    let mut i = sur(d.path(), &serveur(|_, _| Some(archive(GPX))));
    i.sources.paquets[0].empreinte = Some("0".repeat(64));
    assert_eq!(block_on(i.telecharger(&[])).unwrap_err().code(), "telechargement_abime");
    assert!(!i.etat().unwrap().moteur);
}

#[test]
fn les_altitudes_gardent_l_ordre_et_les_absences() {
    let d = tempfile::tempdir().unwrap();
    let a = serveur(|_, corps| {
        let v: Value = serde_json::from_str(corps).unwrap();
        let z: Vec<f64> = v["lon"].as_str().unwrap().split('|').map(|x| x.parse::<f64>().unwrap() * 100.0).collect();
        let z: Vec<f64> = z.into_iter().map(|z| if z > 700.0 { -99999.0 } else { z }).collect();
        Some(json!({ "elevations": z }).to_string().into_bytes())
    });
    let mut points = vec![(1.0, 48.0); ALTITUDES_PAR_DEMANDE];
    points.extend([(2.0, 48.0), (8.0, 47.0)]);
    let z = block_on(sur(d.path(), &a).altitudes(&points)).unwrap();
    assert_eq!(z.len(), ALTITUDES_PAR_DEMANDE + 2);
    assert_eq!(&z[ALTITUDES_PAR_DEMANDE - 1..], [Some(100.0), Some(200.0), None]);
}

/// Avec le réseau et le vrai moteur, sur une petite zone : cargo test -- --ignored
#[test]
#[ignore = "télécharge environ 50 Mo"]
fn le_vrai_moteur_s_installe_et_trace() {
    let d = tempfile::tempdir().unwrap();
    let i = Itineraires::nouveau(&Base::ouvrir(d.path()).unwrap(), Sources::officielles());
    // Île de Flores, aux Açores : une des plus petites zones habitées.
    block_on(i.telecharger(&["W35_N35".into()])).unwrap();
    let c = i.calculer(&[etape(39.4530, -31.1270), etape(39.3790, -31.1700)], 4).unwrap();
    assert!(c.points.len() > 50, "{c:?}");
    assert!(c.points.iter().any(|p| p.2.is_some_and(|z| z > 100.0)));
}
