use super::{serveur::repondre, *};
use crate::base::{Operation, ecrire};
use chrono::NaiveDate;

const JOUR: &str = "2027-01-04";

struct Essai {
    d: tempfile::TempDir,
    b: Base,
    seance: String,
    sortie: String,
}

fn preparer() -> Essai {
    let d = tempfile::tempdir().unwrap();
    let b = Base::ouvrir(d.path()).unwrap();
    let ops: Vec<Operation> = serde_json::from_value(json!([
        { "action": "enregistrer", "table": "seances", "champs": { "jour": "2027-01-05", "type": "endurance",
          "titre": "Fictive", "duree_s": 2700, "blocs": [{ "nom": "facile", "duree_s": 2700, "effort": [2, 4] }] } },
        { "action": "enregistrer", "table": "sorties", "champs": { "cle": "fictive", "sport": "trail", "jour": "2027-01-03",
          "debut_utc": "2027-01-03T09:00:00.000Z", "fuseau": "Europe/Paris", "duree_s": 3600 } },
        { "action": "enregistrer", "table": "courses", "champs": { "nom": "Course fictive", "jour": "2027-01-10", "role": "etape" } },
        { "action": "enregistrer", "table": "reglages", "champs": { "cle": "plan.pauses",
          "valeur": "[{\"debut\":\"2027-01-01\",\"reprise\":null,\"raison\":\"maladie\",\"retirees\":[]}]" } },
    ]))
    .unwrap();
    let ids = b.avec_ecriture(|db| ecrire(db, "test", &ops)).unwrap();
    regler(&b, true).unwrap();
    Essai { d, b, seance: ids[0].clone(), sortie: ids[1].clone() }
}

impl Essai {
    fn appeler(&self, outil: &str, a: Value) -> Res<Value> {
        let aujourdhui: NaiveDate = JOUR.parse().unwrap();
        repondre(self.d.path(), outil, a.as_object().unwrap().clone(), aujourdhui)
    }
}

#[test]
fn claude_lit_la_seance_reellement_prevue() {
    let e = preparer();
    let r = e.appeler("planning", json!({ "du": "2027-01-05", "au": "2027-01-05" })).unwrap();
    assert_eq!(r["seances"][0]["titre"], "Fictive");
    assert_eq!(r["seances"][0]["blocs"][0]["duree_s"], 2700);
    assert_eq!(r["seances"][0]["heure"], Value::Null);
    assert_eq!(r["plan_en_pause"]["raison"], "maladie");
    assert_eq!(r["aujourd_hui"], JOUR);
    let r = e.appeler("planning", json!({})).unwrap();
    assert_eq!(r["courses"][0]["jours_restants"], 6);
    assert!(etat(&e.b).unwrap().dernier_acces.is_some());
}

#[test]
fn chaque_lecture_fonctionne_et_une_absence_reste_vide() {
    let e = preparer();
    let r = e.appeler("sorties", json!({})).unwrap();
    assert_eq!(r["sorties"][0]["distance_m"], Value::Null);
    assert_eq!(r["sorties"][0]["ressenti"], Value::Null);
    assert_eq!(e.appeler("recuperation", json!({})).unwrap()["nuits"], json!([]));
    assert_eq!(e.appeler("courses", json!({})).unwrap()["courses"][0]["nom"], "Course fictive");
    assert!(e.appeler("sorties", json!({ "du": "2026-01-01", "au": "2027-01-01" })).is_err());
    assert!(e.appeler("sorties", json!({ "du": "hier" })).is_err());
}

#[test]
fn sans_accord_rien_ne_se_lit_ni_ne_se_depose() {
    let e = preparer();
    regler(&e.b, false).unwrap();
    for (outil, a) in [("planning", json!({})), ("ajouter_ressenti", json!({ "fatigue": 3 }))] {
        assert_eq!(e.appeler(outil, a).unwrap_err().code(), "autorisation_refusee");
    }
    assert!(noms_depots(e.d.path()).is_empty());
}

#[test]
fn une_proposition_attend_et_ne_touche_pas_la_base() {
    let e = preparer();
    let contenu = json!({ "type": "cotes", "titre": "Côtes", "blocs": [
        { "nom": "echauffement", "duree_s": 900, "effort_min": 2, "effort_max": 4 },
        { "nom": "effort", "duree_s": 60, "fois": 6, "recup_s": 90, "effort_min": 6, "effort_max": 8 } ] });
    let p = json!({ "action": "modifier", "seance_id": e.seance, "jour": "2027-01-07", "contenu": contenu, "raison": "Essai" });
    e.appeler("proposer_changement", p).unwrap();
    let l = e.b.lire("SELECT jour, titre FROM seances", &[]).unwrap();
    assert_eq!((l[0]["jour"].as_str(), l[0]["titre"].as_str()), (Some("2027-01-05"), Some("Fictive")));
    let d = depots(e.d.path()).unwrap();
    assert!(matches!(&d[0].contenu, Contenu::Proposition(_)));
    assert_eq!(json!(d[0])["contenu"]["blocs"][1]["fois"], 6);
    assert_eq!(e.appeler("planning", json!({})).unwrap()["propositions_en_attente"][0]["raison"], "Essai");
    retirer(e.d.path(), &d[0].id).unwrap();
    assert!(noms_depots(e.d.path()).is_empty());
    assert!(retirer(e.d.path(), "../../train-it").is_err());
}

#[test]
fn une_proposition_impossible_est_refusee_tout_de_suite() {
    let e = preparer();
    let bloc = |effort: i32| {
        json!({ "type": "endurance", "titre": "x", "blocs": [
        { "nom": "facile", "duree_s": 1800, "effort_min": effort, "effort_max": 4 }] })
    };
    for p in [
        json!({ "action": "ajouter", "raison": "x", "jour": "2027-01-06" }),
        json!({ "action": "ajouter", "raison": "x", "jour": "2027-01-01", "contenu": bloc(2) }),
        json!({ "action": "ajouter", "raison": "x", "jour": "2027-01-06", "contenu": bloc(5) }),
        json!({ "action": "ajouter", "raison": "x", "jour": "2027-01-06", "heure": "25:00", "contenu": bloc(2) }),
        json!({ "action": "ajouter", "raison": "x", "jour": "2027-01-06", "contenu": bloc(2), "etat": "faite" }),
        json!({ "action": "modifier", "raison": "x", "seance_id": e.seance }),
        json!({ "action": "retirer", "raison": "x", "seance_id": "absente" }),
        json!({ "action": "supprimer", "raison": "x", "seance_id": e.seance }),
    ] {
        assert_eq!(e.appeler("proposer_changement", p.clone()).unwrap_err().code(), "demande_refusee", "{p}");
    }
    e.appeler("proposer_changement", json!({ "action": "retirer", "raison": "x", "seance_id": e.seance })).unwrap();
}

#[test]
fn un_ressenti_garde_seulement_ce_qui_est_dit() {
    let e = preparer();
    let r = e.appeler("ajouter_ressenti", json!({ "fatigue": 6, "signe_alarme": true })).unwrap();
    assert!(r["urgence"].as_str().unwrap().contains("112"));
    e.appeler("ajouter_ressenti", json!({ "sortie_id": e.sortie, "effort": 5, "douleur_zone": "genou" })).unwrap();
    let d = depots(e.d.path()).unwrap();
    assert_eq!(json!(d[0])["saisie"], json!({ "fatigue": 6, "signe_alarme": true }));
    assert_eq!(json!(d[1])["jour"], "2027-01-03");
    for a in [
        json!({}),
        json!({ "fatigue": 11 }),
        json!({ "effort": 5 }),
        json!({ "sortie_id": e.sortie, "fatigue": 5 }),
        json!({ "sortie_id": "absente", "effort": 5 }),
        json!({ "jour": "2027-01-05", "fatigue": 5 }),
        json!({ "fatigue": 5, "poids": 60 }),
    ] {
        assert!(e.appeler("ajouter_ressenti", a.clone()).is_err(), "{a}");
    }
}

#[test]
fn les_depots_ont_une_limite_et_partent_avec_les_donnees() {
    let e = preparer();
    for _ in 0..DEPOTS_MAX {
        e.appeler("ajouter_ressenti", json!({ "fatigue": 3 })).unwrap();
    }
    assert!(e.appeler("ajouter_ressenti", json!({ "fatigue": 3 })).is_err());
    e.b.vider().unwrap();
    assert!(!e.d.path().join("claude").exists());
    assert!(!etat(&e.b).unwrap().autorise);
}

#[test]
fn les_outils_annoncent_s_ils_ecrivent() {
    for o in serveur::outils() {
        let lit = o.annotations.unwrap().read_only_hint.unwrap();
        assert_eq!(lit, !["ajouter_ressenti", "proposer_changement"].contains(&&*o.name), "{}", o.name);
    }
}

#[test]
fn l_extension_lance_ce_programme_meme_avec_une_apostrophe_dans_le_chemin() {
    let octets = extension(Path::new("/tmp/L'app/données"), Path::new("/bin/echo")).unwrap();
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(octets)).unwrap();
    let mut lire = |nom: &str| std::io::read_to_string(z.by_name(nom).unwrap()).unwrap();
    let m: Value = serde_json::from_str(&lire("manifest.json")).unwrap();
    assert_eq!(m["tools"].as_array().unwrap().len(), 6);
    let d = tempfile::tempdir().unwrap();
    let f = d.path().join("lancer.sh");
    std::fs::write(&f, lire("server/lancer.sh")).unwrap();
    let s = std::process::Command::new("/bin/sh").arg(f).output().unwrap();
    assert_eq!(String::from_utf8(s.stdout).unwrap(), "--claude --donnees /tmp/L'app/données\n");
}
