use super::*;
use crate::coffre::Memoire;
use anthropic::transport::mock::MockHttpClient;
use serde_json::json;

fn base() -> (tempfile::TempDir, Base) {
    let d = tempfile::tempdir().unwrap();
    let b = Base::ouvrir(d.path()).unwrap();
    (d, b)
}

fn attendre<T>(f: impl Future<Output = T>) -> T {
    tauri::async_runtime::block_on(f)
}

fn reponse(arret: &str, contenu: &Value) -> Value {
    json!({ "id": "msg_1", "type": "message", "role": "assistant", "model": MODELE, "stop_reason": arret,
            "stop_sequence": null, "content": contenu,
            "usage": { "input_tokens": 20_000, "output_tokens": 2_000,
                       "server_tool_use": { "web_search_requests": 1, "web_fetch_requests": 0 } } })
}

fn page(adresse: &str, source: &Value) -> Value {
    json!({ "type": "web_fetch_tool_result", "tool_use_id": "s1", "content": {
        "type": "web_fetch_result", "url": adresse, "retrieved_at": "2027-01-04T06:00:00Z",
        "content": { "type": "document", "title": null, "source": source } } })
}

fn vide() -> Value {
    json!({ "type": "text", "text": r#"{"informations":[],"passages":[],"materiel":[]}"# })
}

fn site() -> ALire {
    ALire::Site { adresse: "https://exemple.test".into() }
}

#[test]
fn lit_le_site_reprend_apres_une_pause_et_compte_la_depense() {
    let (_d, b) = base();
    let api = MockHttpClient::new();
    let appel = json!({ "type": "server_tool_use", "id": "s1", "name": "web_fetch", "input": { "url": "https://exemple.test" } });
    let texte = json!({ "type": "text", "media_type": "text/plain", "data": "Distance : 42 km" });
    let pdf = json!({ "type": "base64", "media_type": "application/pdf", "data": "JVBERi0=" });
    api.push_json(200, reponse("pause_turn", &json!([appel, page("https://exemple.test", &texte)])));
    api.push_json(200, reponse("end_turn", &json!([page("https://exemple.test/reglement.pdf", &pdf), vide()])));
    let l = attendre(lire(&b, &api.client(), "Trail fictif", &site())).unwrap();
    assert_eq!(l.pages.len(), 2);
    assert_eq!(l.pages[0].texte.as_deref(), Some("Distance : 42 km"));
    assert_eq!(l.pages[1].texte, None, "un PDF ne se vérifie pas mot à mot");
    assert_eq!(l.donnees["materiel"], json!([]));

    let demandes = api.requests();
    let premiere = demandes[0].json();
    assert_eq!(premiere["tools"][0]["allowed_callers"], json!(["direct"]));
    assert!(premiere["tools"][0]["blocked_domains"].as_array().unwrap().contains(&json!("itra.run")));
    assert_eq!(demandes[1].json()["messages"][1]["role"], "assistant", "la reprise renvoie la réponse en pause");

    let attendu = 2.0 * (0.002 + 0.001 + 0.01);
    assert!((depense_du_mois(&b, Utc::now()).unwrap() - attendu).abs() < 1e-9);
}

#[test]
fn le_plafond_arrete_avant_l_appel() {
    let (_d, b) = base();
    regler_plafond(&b, 0.1).unwrap();
    let api = MockHttpClient::new();
    let e = attendre(chercher(&b, &api.client(), "trail", "2027-01-04")).unwrap_err();
    assert_eq!((e.code(), api.requests().len()), ("plafond_atteint", 0));
    assert!(regler_plafond(&b, f64::NAN).is_err());
}

#[test]
fn une_reponse_coupee_ou_un_site_muet_ne_donne_rien() {
    let (_d, b) = base();
    let api = MockHttpClient::new();
    api.push_json(200, reponse("max_tokens", &json!([{ "type": "text", "text": "{\"cour" }])));
    api.push_json(200, reponse("end_turn", &json!([vide()])));
    let e = attendre(lire(&b, &api.client(), "x", &site())).unwrap_err();
    assert_eq!(e.code(), "reponse_inexploitable");
    let e = attendre(lire(&b, &api.client(), "x", &site())).unwrap_err();
    assert_eq!(e.code(), "site_illisible");
    assert_eq!(b.lire("SELECT n FROM ia_appels", &[]).unwrap().len(), 2, "un échec facturé reste compté");
}

#[test]
fn une_cle_refusee_se_dit_et_ne_coute_rien() {
    let (_d, b) = base();
    let api = MockHttpClient::new();
    api.push_json(
        401,
        json!({ "type": "error", "error": { "type": "authentication_error", "message": "invalid x-api-key" } }),
    );
    let e = attendre(chercher(&b, &api.client(), "trail", "2027-01-04")).unwrap_err();
    assert_eq!(e.code(), "cle_refusee");
    assert!(b.lire("SELECT n FROM ia_appels", &[]).unwrap().is_empty());
}

#[test]
fn la_cle_reste_dans_le_coffre() {
    let (_d, b) = base();
    let coffre = Memoire::default();
    assert_eq!(client_range(&coffre).unwrap_err().code(), "cle_absente");
    coffre.ranger(CLE, "essai").unwrap();
    let vu = serde_json::to_string(&etat(&b, &coffre).unwrap()).unwrap();
    assert!(vu.contains(r#""cle_presente":true"#) && !vu.contains("essai"));
    oublier_cle(&coffre).unwrap();
    oublier_cle(&coffre).unwrap();
    assert!(!etat(&b, &coffre).unwrap().cle_presente);
}

#[test]
fn un_document_doit_etre_un_pdf() {
    let (_d, b) = base();
    let r = crate::originaux::ranger(&b, "faux.pdf", b"pas un pdf").unwrap();
    let empreinte = serde_json::to_value(&r).unwrap()["empreinte"].as_str().unwrap().to_string();
    let quoi = ALire::Document { empreinte, nom: "faux.pdf".into() };
    let e = attendre(lire(&b, &MockHttpClient::new().client(), "x", &quoi)).unwrap_err();
    assert_eq!(e.code(), "document_refuse");
}

#[test]
fn une_phrase_devient_une_seance_sans_rien_envoyer_d_autre() {
    let (_d, b) = base();
    let api = MockHttpClient::new();
    let seance = json!({ "comprise": true, "titre": "Côtes courtes", "type": "cotes", "blocs": [] });
    api.push_json(200, reponse("end_turn", &json!([{ "type": "text", "text": seance.to_string() }])));
    let lu = attendre(composer(&b, &api.client(), " 6 côtes de 30 secondes ")).unwrap();
    assert_eq!(lu, seance);
    let demande = api.requests()[0].json();
    assert_eq!(demande["messages"].as_array().unwrap().len(), 1);
    assert!(demande["messages"][0].to_string().contains("6 côtes de 30 secondes"));
    assert!(demande.get("tools").is_none());
    assert_eq!(attendre(composer(&b, &api.client(), "  ")).unwrap_err().code(), "demande_refusee");
}
