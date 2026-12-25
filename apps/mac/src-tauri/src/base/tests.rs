use super::*;
use serde_json::json;

fn base() -> (tempfile::TempDir, Base) {
    let d = tempfile::tempdir().unwrap();
    let b = Base::ouvrir(d.path()).unwrap();
    (d, b)
}

fn faire(b: &Base, ops: Value) -> Res<Vec<String>> {
    let ops: Vec<Operation> = serde_json::from_value(ops).unwrap();
    b.avec_ecriture(|db| ecrire(db, "test", &ops))
}

fn seance(jour: &str) -> Value {
    json!({ "action": "enregistrer", "table": "seances",
            "champs": { "jour": jour, "type": "endurance", "titre": "Facile", "duree_s": 2700 } })
}

#[test]
fn chaque_modification_garde_sa_trace() {
    let (_d, b) = base();
    let id = faire(&b, json!([seance("2027-01-04")])).unwrap().remove(0);
    faire(&b, json!([{ "action": "enregistrer", "table": "seances", "id": id, "champs": { "duree_s": 1800, "titre": "Facile" } }])).unwrap();
    faire(&b, json!([{ "action": "enregistrer", "table": "seances", "id": id, "champs": { "duree_s": 1800.0 } }]))
        .unwrap();
    faire(&b, json!([{ "action": "supprimer", "table": "seances", "id": id }])).unwrap();
    let h = b.lire("SELECT avant, apres FROM historique ORDER BY n", &[]).unwrap();
    assert_eq!(h.len(), 3, "une écriture sans changement ne laisse pas de trace");
    assert_eq!(h[1]["avant"], json!(r#"{"duree_s":2700.0}"#));
    assert_eq!(h[1]["apres"], json!(r#"{"duree_s":1800}"#));
    let l = b.lire("SELECT supprime_le, appareil_id, profil_id FROM seances", &[]).unwrap();
    assert!(l[0].values().all(Value::is_string), "la ligne reste, marquée comme supprimée");
    faire(&b, json!([{ "action": "retablir", "table": "seances", "id": id }])).unwrap();
    assert_eq!(b.lire("SELECT id FROM seances WHERE supprime_le IS NULL", &[]).unwrap().len(), 1);
}

#[test]
fn tout_ou_rien() {
    let (_d, b) = base();
    let r = faire(
        &b,
        json!([seance("2027-01-04"), { "action": "enregistrer", "table": "seances", "champs": { "jour": "x" } }]),
    );
    assert!(r.is_err());
    assert!(b.lire("SELECT id FROM seances", &[]).unwrap().is_empty());
    assert!(b.lire("SELECT n FROM historique", &[]).unwrap().is_empty());
}

#[test]
fn refuse_ce_qui_contourne_les_regles() {
    let (_d, b) = base();
    for op in [
        json!({ "action": "enregistrer", "table": "historique", "champs": {} }),
        json!({ "action": "enregistrer", "table": "seances", "champs": { "cree_le": "2000" } }),
        json!({ "action": "enregistrer", "table": "seances", "champs": { "titre) --": "x" } }),
    ] {
        assert_eq!(faire(&b, json!([op])).unwrap_err().code(), "demande_refusee");
    }
    for sql in [
        "DELETE FROM seances",
        "VACUUM INTO '/tmp/x'",
        "ATTACH '/tmp/x' AS y",
        "WITH a AS (SELECT 1) DELETE FROM seances",
    ] {
        assert!(b.lire(sql, &[]).is_err(), "{sql}");
    }
}

#[test]
fn une_seule_course_principale() {
    let (_d, b) = base();
    let c = |nom| json!({ "action": "enregistrer", "table": "courses", "champs": { "nom": nom, "jour": "2027-10-02", "role": "principale" } });
    faire(&b, json!([c("A")])).unwrap();
    assert_eq!(faire(&b, json!([c("B")])).unwrap_err().code(), "doublon");
}

#[test]
fn copie_avant_chaque_evolution_et_retour_en_arriere_si_elle_echoue() {
    let d = tempfile::tempdir().unwrap();
    let mut db = Connection::open(d.path().join("a.db")).unwrap();
    let copies = d.path().join("copies");
    let nombre = || std::fs::read_dir(&copies).map_or(0, |r| r.count());
    evolutions::appliquer(&mut db, &[("1", "CREATE TABLE a (x)")], &copies).unwrap();
    assert_eq!(nombre(), 0, "une base neuve n'a rien à copier");
    let r = evolutions::appliquer(&mut db, &[("1", ""), ("2", "CREATE TABLE b (x); FAUX;")], &copies);
    assert!(r.is_err());
    assert_eq!((evolutions::version(&db).unwrap(), nombre()), (1, 1));
    assert!(db.prepare("SELECT * FROM b").is_err());
    evolutions::appliquer(&mut db, &[("1", ""), ("2", "CREATE TABLE b (x)")], &copies).unwrap();
    assert_eq!(evolutions::version(&db).unwrap(), 2);
    assert_eq!(evolutions::appliquer(&mut db, &[("1", "")], &copies).unwrap_err().code(), "base_plus_recente");
}

/// Une évolution publiée ne change plus. Pour en ajouter une : ajouter son empreinte ici.
#[test]
fn les_evolutions_publiees_sont_figees() {
    let publiees: Vec<&str> = include_str!("../../migrations/empreintes.txt").lines().collect();
    let actuelles: Vec<String> =
        evolutions::EVOLUTIONS.iter().map(|(n, s)| format!("{} {n}", evolutions::empreinte(s))).collect();
    assert_eq!(publiees, actuelles);
}

#[test]
fn une_base_abimee_n_empeche_pas_d_ouvrir_l_app() {
    let d = tempfile::tempdir().unwrap();
    std::fs::write(d.path().join("train-it.db"), vec![7u8; 9000]).unwrap();
    let b = Base::ouvrir(d.path()).unwrap();
    assert_eq!(b.lire("SELECT 1", &[]).unwrap_err().code(), "base_indisponible");
    assert_eq!(std::fs::read(b.fichier()).unwrap(), vec![7u8; 9000], "le fichier abîmé reste intact");
}

#[test]
fn une_base_abimee_en_cours_d_usage_est_refermee() {
    let (_d, b) = base();
    let ops: Vec<Value> = (0..400).map(|i| seance(&format!("jour {i}"))).collect();
    faire(&b, json!(ops)).unwrap();
    b.controler().unwrap();
    b.avec_ecriture(|db| Ok(db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE)")?)).unwrap();
    let mut octets = std::fs::read(b.fichier()).unwrap();
    let milieu = octets.len() / 2;
    octets[milieu..].fill(0xAA);
    std::fs::write(b.fichier(), octets).unwrap();
    assert!(b.controler().is_err());
    assert_eq!(faire(&b, json!([seance("2027-01-05")])).unwrap_err().code(), "base_indisponible");
}
