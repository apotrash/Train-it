/**
 * Parcours automatisé dans la vraie app, sur une base vide et des données fictives.
 * Linux seulement (Apple ne fournit pas de pilote pour WKWebView). Il faut webkit2gtk-driver et Xvfb.
 * Avant : pnpm app --no-bundle --debug
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as attendre } from "node:timers/promises";
import { fabriquerFit } from "../packages/fit/test/fabriquer.ts";

const RACINE = join(import.meta.dirname, "..");
const APP = process.env.TRAIN_IT ?? join(RACINE, "apps/mac/src-tauri/target/debug/train-it");
const CAPTURES = join(RACINE, "captures");
const PORT = 4455;
const donnees = mkdtempSync(join(tmpdir(), "train-it-"));
const cloud = mkdtempSync(join(tmpdir(), "train-it-cloud-"));
const maison = mkdtempSync(join(tmpdir(), "train-it-maison-"));
mkdirSync(CAPTURES, { recursive: true });

const pilote = spawn(
  "dbus-run-session",
  ["--", "xvfb-run", "-a", "-s", "-screen 0 1400x1000x24", "WebKitWebDriver", `--port=${PORT}`],
  {
    stdio: "ignore",
    detached: true,
    // Autorise le pilotage de la fenêtre, comme le fait tauri-driver.
    // Langue système inhabituelle, voulue : elle a déjà vidé l'écran d'une sortie.
    env: {
      ...process.env,
      HOME: maison,
      LC_ALL: "C.UTF-8",
      TAURI_AUTOMATION: "true",
      TAURI_WEBVIEW_AUTOMATION: "true",
    },
  },
);
process.once("SIGTERM", () => {
  process.kill(-pilote.pid);
  process.exit(1);
});
let session = "";

/** Faux Google : autorise tout de suite, vérifie la preuve PKCE, rend les heures occupées demandées. */
const google = { occupe: [], defi: "", refuse: false };
/** Faux moteur de tracé : un point au milieu de chaque tronçon, sans suivre de vrais chemins. */
const FAUX_JAVA = `#!/bin/sh
for a; do :; done
printf 'Content-type: text/plain\\n\\n'
echo "$a" | sed 's/^lonlats=//; s/&.*//' | tr '|' '\\n' | awk -F, 'NR>1{printf "<trkpt lon=\\"%f\\" lat=\\"%f\\"></trkpt>\\n",($1+x)/2,($2+y)/2} {printf "<trkpt lon=\\"%f\\" lat=\\"%f\\"></trkpt>\\n",$1,$2; x=$1; y=$2}'
`;
function moteurFictif() {
  const d = mkdtempSync(join(tmpdir(), "train-it-moteur-"));
  writeFileSync(join(d, "faux-java"), FAUX_JAVA);
  chmodSync(join(d, "faux-java"), 0o755);
  return spawnSync("tar", ["-czf", "-", "-C", d, "faux-java"]).stdout;
}
const ign = { muet: false };
const serveur = createServer(async (req, rep) => {
  const url = new URL(req.url, "http://faux");
  let corps = "";
  for await (const m of req) corps += m;
  const json = (statut, o) => rep.writeHead(statut, { "content-type": "application/json" }).end(JSON.stringify(o));
  if (url.pathname === "/moteur.tgz") return rep.end(moteurFictif());
  if (url.pathname === "/zones/E0_N45.rd5") return rep.end(Buffer.alloc(3_000_000));
  if (url.pathname === "/altitudes") {
    if (ign.muet) return json(503, {});
    // Une montée régulière vers le nord : 100 m par centième de degré.
    const lat = JSON.parse(corps).lat.split("|").map(Number);
    return json(200, { elevations: lat.map((l) => (l - 40) * 10_000) });
  }
  if (url.pathname === "/lieux") {
    const f = { properties: { toponym: "Lieu fictif", postcode: ["00000"] }, geometry: { coordinates: [2.5, 48.2] } };
    return json(200, { features: url.searchParams.get("q") === "rien" ? [] : [f] });
  }
  if (url.pathname === "/autorisation") {
    google.defi = url.searchParams.get("code_challenge");
    const retour = new URL(url.searchParams.get("redirect_uri"));
    retour.search = new URLSearchParams({ state: url.searchParams.get("state"), code: "code-fictif" });
    return rep.writeHead(302, { location: retour.href }).end();
  }
  if (url.pathname === "/jeton") {
    const f = new URLSearchParams(corps);
    const preuve = createHash("sha256")
      .update(f.get("code_verifier") ?? "")
      .digest("base64url");
    const juste = f.get("grant_type") === "refresh_token" ? !google.refuse : preuve === google.defi;
    if (!juste) return json(400, { error: "invalid_grant" });
    const scope = "https://www.googleapis.com/auth/calendar.freebusy";
    return json(200, { access_token: "court", expires_in: 3600, refresh_token: "long", scope });
  }
  if (url.pathname === "/occupation") {
    if (google.refuse) return json(401, {});
    return json(200, { calendars: { primary: { busy: google.occupe } } });
  }
  json(200, {});
});
await new Promise((fin) => serveur.listen(0, "127.0.0.1", fin));
const FAUX = `http://127.0.0.1:${serveur.address().port}`;

async function wd(methode, chemin, corps) {
  const r = await fetch(`http://127.0.0.1:${PORT}${chemin}`, {
    method: methode,
    ...(corps ? { body: JSON.stringify(corps) } : {}),
  });
  const { value } = await r.json();
  if (value?.error) throw new Error(`${value.error} : ${value.message}`);
  return value;
}
const js = (script, ...args) => wd("POST", `/session/${session}/execute/sync`, { script, args });

async function ouvrir() {
  const capabilities = {
    alwaysMatch: {
      "webkitgtk:browserOptions": {
        binary: APP,
        args: ["--donnees", donnees, "--faux-google", FAUX, "--faux-itineraires", FAUX],
      },
    },
  };
  session = (await wd("POST", "/session", { capabilities })).sessionId;
}
async function fermer() {
  await wd("DELETE", `/session/${session}`);
  await attendre(500);
  // Le pilote doit avoir arrêté l'app : sinon la réouverture ne prouverait rien.
  exiger(spawnSync("pgrep", ["-f", "--", `--donnees ${donnees}`]).status === 1, "L'app tourne encore.");
}
async function voir(texte, delai = 10_000) {
  const fin = Date.now() + delai;
  while (Date.now() < fin) {
    if (await js("return document.body.innerText.includes(arguments[0])", texte)) return;
    await attendre(50);
  }
  throw new Error(`Texte absent : « ${texte} »\n${await js("return document.body.innerText")}`);
}
async function cliquer(texte) {
  await voir(texte);
  const fait = await js(
    "const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===arguments[0]); b?.click(); return !!b",
    texte,
  );
  if (!fait) throw new Error(`Bouton absent : « ${texte} »`);
}
async function remplir(valeurs) {
  for (const [nom, v] of Object.entries(valeurs)) {
    const fait = await js(
      "const c=document.querySelector('[name='+arguments[0]+']'); if(c) c.value=arguments[1]; return !!c",
      nom,
      String(v),
    );
    if (!fait) throw new Error(`Champ absent : ${nom}`);
  }
}
/** Parle au programme comme le fait l'app Claude : une question par ligne, une réponse par ligne. */
async function demanderAClaude(outil, args) {
  const p = spawn(APP, ["--claude", "--donnees", donnees], { stdio: ["pipe", "pipe", "ignore"] });
  const lignes = createInterface({ input: p.stdout })[Symbol.asyncIterator]();
  const ecrire = (o) => p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...o })}\n`);
  const lireLigne = async () => JSON.parse((await lignes.next()).value).result;
  const client = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "parcours", version: "1" } };
  ecrire({ id: 1, method: "initialize", params: client });
  await lireLigne();
  ecrire({ method: "notifications/initialized" });
  ecrire({ id: 2, method: "tools/call", params: { name: outil, arguments: args } });
  const r = await lireLigne();
  p.stdin.end();
  return r;
}
async function capture(nom) {
  writeFileSync(join(CAPTURES, `${nom}.png`), Buffer.from(await wd("GET", `/session/${session}/screenshot`), "base64"));
}
async function deposer(nom, octets) {
  await js(
    `const o=Uint8Array.from(atob(arguments[1]),c=>c.charCodeAt(0)); const d=new DataTransfer();
     d.items.add(new File([o],arguments[0])); window.dispatchEvent(new DragEvent("drop",{dataTransfer:d,bubbles:true,cancelable:true}))`,
    nom,
    Buffer.from(octets).toString("base64"),
  );
}
async function choisirFichier(accepte, nom, texte) {
  const fait = await js(
    `const c=document.querySelector('input[type=file][accept="'+arguments[0]+'"]'); if(!c) return false;
     const d=new DataTransfer(); d.items.add(new File([arguments[2]],arguments[1])); c.files=d.files;
     c.dispatchEvent(new Event("change",{bubbles:true})); return true`,
    accepte,
    nom,
    texte,
  );
  if (!fait) throw new Error(`Choix de fichier absent : ${accepte}`);
}
const gpxFictif = () =>
  `<gpx><trk><trkseg>${Array.from({ length: 300 }, (_, i) => `<trkpt lat="${46 + i / 5000}" lon="6"><ele>${500 + i}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`;
const jour = (n = 0) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("sv-SE");
const NIVEAU = { sorties_actuelles: 3, plus_longue: 15, habituelle: 10, habituelle_duree: 65 };
const etape = (nom) => console.log(`ok    ${nom}`);
const exiger = (vrai, dit) => {
  if (!vrai) throw new Error(dit);
};

try {
  for (let i = 0; ; i++) {
    try {
      await wd("GET", "/status");
      break;
    } catch (e) {
      if (i > 50) throw e;
      await attendre(200);
    }
  }
  await ouvrir();
  // Première ouverture sans course, avec un signe d'alerte et un arrêt en route.
  await voir("Train-it prépare ta course, semaine après semaine.");
  await capture("1-premiere-ouverture");
  await cliquer("Commencer");
  await voir("Étape 1 sur 6");
  await cliquer("Pas encore de course");
  await voir("Étape 2 sur 6");
  await remplir(NIVEAU);
  await cliquer("Continuer");
  await voir("Étape 3 sur 6");
  await remplir({ douleur: 0 });
  await cliquer("Continuer");
  await attendre(200);
  await voir("Étape 3 sur 6");
  await fermer();
  await ouvrir();
  await voir("Étape 3 sur 6");
  await cliquer("Étape précédente");
  await voir("Étape 2 sur 6");
  while ((await js("return document.querySelector('[name=habituelle]')?.value")) !== "10") await attendre(50);
  await cliquer("Continuer");
  await voir("Étape 3 sur 6");
  await remplir({ douleur: 0, alerte: "oui" });
  await cliquer("Continuer");
  await voir("Étape 4 sur 6");
  await cliquer("Voir ma première semaine");
  await voir("Vois d'abord un médecin.");
  await capture("1-avis-medical");
  await cliquer("Continuer sans garder de semaine");
  await cliquer("Terminer, sauvegarder plus tard");
  await voir("Avis médical attendu");
  exiger(!(await js("return document.body.innerText.includes('Première ouverture')")), "L'accueil doit disparaître.");
  await cliquer("Planning");
  await cliquer("Proposer la semaine");
  await voir("Vois d'abord un médecin.");
  await cliquer("Aujourd'hui");
  await cliquer("Un médecin m'a donné son accord");
  while (await js("return document.body.innerText.includes('Avis médical attendu')")) await attendre(50);
  await voir("Pas de séance prévue aujourd'hui.");
  etape("première ouverture : reprise après fermeture, réponse obligatoire, signe d'alerte sans séance");

  await cliquer("Courses");
  await cliquer("Ajouter une course");
  await voir("ajoute ta clé Claude dans Réglages");
  // Après cette édition, relever la suivante dans `catalogue/templiers.json`.
  if (jour(0) <= "2027-10-24") {
    await cliquer("Choisir");
    await voir("Vérifie avant d'enregistrer");
    await voir("festivaldestempliers.com/courses/grand-trail-des-templiers, lu le");
    await capture("2-catalogue");
    await cliquer("Enregistrer");
    await voir("Grand Trail des Templiers, dimanche 24 octobre 2027");
    await cliquer("Voir la fiche");
    await voir("km 36,3, Saint-André-de-Vézines, ravitaillement, barrière 12h05");
    await voir("Ouvrir la page de la trace");
    await voir("Départs par vagues");
    await cliquer("Supprimer");
    await voir("Grand Trail des Templiers supprimée.");
    etape("course du catalogue choisie, vérifiée, enregistrée");
    await cliquer("Ajouter une course");
  }
  await cliquer("Remplir à la main");
  await voir("Nouvelle course");
  await cliquer("Ajouter un point de passage");
  await voir("Lieu de passage");
  await remplir({
    nom: "Trail fictif",
    jour: jour(200),
    distance: 50,
    inscription_debut: jour(3),
    site: "https://trail.test",
  });
  await remplir({ passage_km_0: 18, passage_nom_0: "Col du Test", passage_barriere_0: "11h00", materiel: "Gobelet" });
  await cliquer("Enregistrer");
  await voir("dans 200 jours");
  await cliquer("Voir la fiche");
  await voir("km 18, Col du Test, barrière 11h00");
  await voir("Saisi par toi");
  await choisirFichier(".gpx", "fictive.gpx", gpxFictif());
  await voir("Mesuré sur la trace");
  await voir("fictive.gpx, lu le");
  await capture("2-courses");
  await cliquer("Fermer la fiche");
  etape("course saisie à la main, trace GPX ajoutée, décompte affiché");

  await cliquer("Planning");
  await cliquer("Cette semaine");
  await cliquer("Ajouter une séance");
  await voir("Avec ta clé Claude, une phrase suffit");
  await cliquer("Côtes");
  while ((await js("return document.querySelector('[name=type]').value")) !== "cotes") await attendre(50);
  await remplir({ jour: jour() });
  await cliquer("Ajouter une partie");
  while ((await js("return document.querySelectorAll('[name^=bloc_nom]').length")) !== 4) await attendre(50);
  await remplir({ bloc_duree_3: "0:30", bloc_fois_3: 6, bloc_cible_3: "allure", bloc_cible_de_3: "5:00" });
  await cliquer("Enregistrer");
  await voir("Vérifie la cible");
  await remplir({ bloc_cible_a_3: "5:30" });
  await js("document.querySelector('[name=modele]').click()");
  await capture("3-createur");
  await cliquer("Enregistrer");
  await voir("Déplacer");
  await js("document.querySelector('.carte-seance details').open = true");
  await voir("6 fois 30 s, effort 6 à 8 sur 10, entre 5 min 00 par km et 5 min 30 par km, puis 1 min de récupération");
  await cliquer("Modifier");
  await voir("Mes modèles");
  // Retirer la partie ajoutée : la séance retrouve une heure.
  await js("[...document.querySelectorAll('button')].filter(b=>b.textContent==='Retirer cette partie')[2].click()");
  await cliquer("Enregistrer");
  await voir("1 h 00");
  etape("séance composée depuis un modèle, cible contrôlée, modèle gardé, séance modifiée");

  await cliquer("Semaine suivante");
  await cliquer("Mes disponibilités");
  await voir("Au plus tôt");
  await remplir(NIVEAU);
  await cliquer("Enregistrer");
  while (await js("return !!document.querySelector('[name=habituelle]')")) await attendre(50);
  await cliquer("Proposer la semaine");
  await voir("Semaine de calage : rien de dur");
  await capture("3-semaine-proposee");
  await cliquer("Garder cette semaine");
  await voir("Supprimer");
  const colonnes = () =>
    js(
      "return [...document.querySelectorAll('.semaine > li')].map(c=>[...c.querySelectorAll('article > p:first-child')].map(p=>p.textContent).join('+'))",
    );
  const avant = await colonnes();
  exiger(avant[6] === "Sortie longue", `La sortie longue doit être dimanche : ${avant}`);
  // Glisser la séance facile sur le lundi, puis la dure la veille de la longue : ce second geste est refusé.
  const glisser = (de, vers) =>
    js(
      `const l=document.querySelectorAll('.semaine > li'); const d=new DataTransfer();
       l[arguments[0]].querySelector('article').dispatchEvent(new DragEvent('dragstart',{dataTransfer:d,bubbles:true}));
       l[arguments[1]].dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}))`,
      de,
      vers,
    );
  await glisser(3, 4);
  for (let i = 0; !(await colonnes())[4].includes("Endurance facile"); i++) {
    exiger(i < 100, `La séance n'a pas bougé : ${await colonnes()}`);
    await attendre(50);
  }
  await cliquer("Ajouter une séance");
  await cliquer("Côtes");
  while ((await js("return document.querySelector('[name=type]').value")) !== "cotes") await attendre(50);
  const mercredi = jour(((8 - new Date().getDay()) % 7 || 7) + 2);
  await remplir({ jour: mercredi });
  await cliquer("Enregistrer");
  for (let i = 0; !(await colonnes())[2].includes("Côtes"); i++) {
    exiger(i < 100, `Les côtes manquent : ${await colonnes()}`);
    await attendre(50);
  }
  await glisser(2, 5);
  await voir("Une autre séance dure est à moins de 48 heures.");
  exiger((await colonnes())[2].includes("Côtes"), "La séance refusée doit rester à sa place.");
  await capture("3-planning");
  etape("semaine proposée, gardée, séance glissée, déplacement risqué refusé");

  // L'alerte « Le travail bloque » dépend du jour où tourne ce parcours : elle est vérifiée par les tests des données.
  const dimanche = new Date();
  dimanche.setHours(0, 0, 0, 0);
  dimanche.setDate(dimanche.getDate() + (7 - (dimanche.getDay() || 7)) + 7);
  google.occupe = [{ start: dimanche.toISOString(), end: new Date(dimanche.getTime() + 86_400_000).toISOString() }];
  await cliquer("Réglages");
  await cliquer("Connexions");
  await cliquer("Connecter");
  await remplir({ client_id: "fictif.apps.googleusercontent.com", client_secret: "secret-fictif" });
  await capture("3-agenda");
  await cliquer("Continuer dans le navigateur");
  await voir("Google Agenda : heures lues");
  await cliquer("Planning");
  await cliquer("Cette semaine");
  await cliquer("Semaine suivante");
  await voir("Occupé, 00 h 00 à 00 h 00");
  await capture("3-planning-occupe");
  google.refuse = true;
  await cliquer("Réglages");
  await cliquer("Connexions");
  await cliquer("Synchroniser");
  await voir("l'accès a expiré");
  google.refuse = false;
  await cliquer("Reconnecter");
  await voir("Google Agenda : heures lues");
  await cliquer("Déconnecter");
  await voir("Google Agenda : pas connecté.");
  await cliquer("Planning");
  await cliquer("Cette semaine");
  await cliquer("Semaine suivante");
  await voir("Sortie longue");
  exiger(
    !(await js("return document.body.innerText.includes('Occupé,')")),
    "Les heures occupées doivent être effacées.",
  );
  etape("agenda connecté, heures occupées affichées, accès expiré, reconnexion, déconnexion");

  await cliquer("Aujourd'hui");
  await voir("dans 200 jours. Ton plan commence lundi");
  await remplir({ fatigue: 3, douleur: 2, douleur_zone: "mollet" });
  await cliquer("Enregistrer le ressenti");
  await voir("Orange : allège aujourd'hui");
  await voir("Endurance facile, 40 min");
  await capture("4-seance-allegee");
  await cliquer("Revenir à la séance d'origine");
  await voir("Côtes, 1 h 00");
  await voir("Tes données n'ont pas encore de sauvegarde");
  await voir("Trail fictif : les inscriptions ouvrent");
  await cliquer("Planning");
  await cliquer("Changements");
  await voir("Côtes, 1 h 00 devient Endurance facile, 40 min.");
  await voir("Annulé par toi");
  await cliquer("Saison");
  await voir("environ 9 semaines");
  await voir("Affûtage");
  await capture("4-saison");
  await cliquer("Aujourd'hui");
  await cliquer("Tes données n'ont pas encore de sauvegarde");
  await voir("Sauvegarde chiffrée");
  etape("douleur légère : séance allégée, raison visible, retour en arrière, trace gardée ; saison et points à voir");

  await cliquer("Aujourd'hui");
  await cliquer("C'est fait");
  await voir("La distance sert à faire progresser");
  await capture("5-noter");
  await remplir({ distance: 9.5 });
  await cliquer("Enregistrer la sortie");
  await voir("Noté par toi");
  await voir("Effort, de 1 à 10");
  await capture("5-sortie-notee");
  await cliquer("Aujourd'hui");
  await voir("Faite");
  etape("séance notée à la main, sans montre");

  const debut = new Date(Date.now() - 3 * 3_600_000);
  const fit = fabriquerFit({
    debut,
    duree_s: 36_000 / 10,
    altitude: (t) => 100 + 60 * Math.sin(t / 300),
    fc: (t) => 140 + 10 * Math.sin(t / 200),
  });
  await deposer("fictive.fit", fit);
  await voir("1 sortie importée.");
  await deposer("fictive.fit", fit);
  await voir("1 sortie était déjà là.");
  await deposer("faux.fit", new TextEncoder().encode("pas un fichier de montre"));
  await voir("n'est pas au format FIT");
  exiger(
    (await js("return document.querySelectorAll('.liste .lien').length")) === 1,
    "Le fichier de la montre doit compléter la sortie notée, pas en ajouter une.",
  );
  etape("import par dépôt, doublon et fichier faux reconnus");

  const t = Date.now();
  await js("document.querySelector('.liste .lien').click()");
  await voir("Allure ajustée à la pente");
  while (
    !(await js(
      "return document.querySelectorAll('.uplot canvas').length === 2 && !!document.querySelector('.carte canvas')",
    ))
  ) {
    if (Date.now() - t > 15_000) {
      const webgl = await js("return !!document.createElement('canvas').getContext('webgl2')");
      throw new Error(
        `Carte ou courbes absentes (WebGL : ${webgl}, langue : ${await js("return navigator.language")})\n${await js("return document.body.innerText")}`,
      );
    }
    await attendre(20);
  }
  etape(`sortie, carte et courbes affichées en ${Date.now() - t} ms (rendu logiciel)`);
  await attendre(1500);
  await capture("5-sortie");

  // Sans accélération graphique, la carte manque mais la sortie reste lisible.
  await cliquer("Toutes les sorties");
  await js(
    "const g=window.contexte=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(t,...a){return t.startsWith('webgl')?null:g.call(this,t,...a)}",
  );
  await voir("1 h 00");
  await js("document.querySelector('.liste .lien').click()");
  await voir("La carte ne peut pas s'afficher");
  await voir("Courbes selon la distance");
  await js("HTMLCanvasElement.prototype.getContext=window.contexte");
  etape("sans carte graphique, le reste de la sortie s'affiche");

  await cliquer("Réglages");
  await cliquer("Données et sauvegarde");
  // Le formulaire de restauration a aussi un champ « dossier », affiché avant celui-ci : attendre le bon.
  await voir("Utiliser ce dossier");
  await remplir({ dossier: cloud });
  await cliquer("Utiliser ce dossier");
  await cliquer("Activer la sauvegarde");
  await voir("Note ces douze mots");
  const phrase = await js("return document.querySelector('.phrase').textContent");
  exiger(phrase.split(" ").length === 12, "La phrase doit avoir douze mots.");
  await cliquer("C'est noté");
  await remplir({ phrase });
  await cliquer("Activer");
  await voir("Dernière sauvegarde");
  await cliquer("Essayer une restauration");
  await voir("Dernier essai de restauration réussi");
  await cliquer("Affichage");
  const fond = () => js("return getComputedStyle(document.body).backgroundColor");
  await cliquer("Clair");
  const clair = await fond();
  await cliquer("Sombre");
  for (let i = 0; (await fond()) === clair; i++) {
    exiger(i < 100, "Le mode sombre doit changer le fond.");
    await attendre(50);
  }
  await capture("6-sombre");
  await cliquer("Comme le Mac");
  await cliquer("Notifications");
  await cliquer("Activer les notifications");
  await voir("Activées : deux par jour au plus");
  // Laisse passer une vérification : une erreur viderait l'écran ou bloquerait la suite.
  await attendre(3500);
  await capture("6-reglages");
  exiger(readdirSync(join(cloud, "Train-it", "originaux")).length === 2, "La sortie et la trace doivent être gardées.");
  etape("sauvegarde chiffrée activée, essai de restauration réussi");

  await cliquer("Moi");
  await voir("Plus longue sortie");
  await remplir({ prenom: "Prénom fictif", fc_max: 190, zone1: 120, zone2: 140, zone3: 160 });
  await cliquer("Enregistrer mon profil");
  await voir("Remplis les quatre limites de zone");
  await remplir({ zone4: 175 });
  await cliquer("Enregistrer mon profil");
  await voir("Enregistré.");
  await cliquer("Planning");
  await cliquer("Moi");
  await voir("Mon profil");
  exiger(
    (await js("return document.querySelector('[name=prenom]').value")) === "Prénom fictif",
    "Le profil doit être retrouvé.",
  );
  await capture("6-moi");
  etape("profil facultatif, zones contrôlées, réponses retrouvées");

  await cliquer("Planning");
  await cliquer("Cette semaine");
  await cliquer("Semaine suivante");
  await cliquer("Mettre le plan en pause");
  await cliquer("Mettre en pause");
  await voir("Plan en pause");
  await voir("Aucune séance cette semaine.");
  await cliquer("Proposer la semaine");
  await voir("Ton plan est en pause.");
  await cliquer("Annuler la pause");
  await voir("Sortie longue");
  await cliquer("Mettre le plan en pause");
  await cliquer("Mettre en pause");
  await cliquer("Reprendre le plan");
  await cliquer("Mettre le plan en pause");
  await cliquer("Annuler");
  await cliquer("Proposer la semaine");
  await voir("Reprise après 1 jour d'arrêt, semaine 1 sur 1");
  await capture("3-reprise");
  await cliquer("Garder cette semaine");
  etape("plan en pause, annulé, repris avec une semaine plus légère");

  await cliquer("Courses");
  await cliquer("Traces");
  await voir("Aucune trace pour le moment.");
  await choisirFichier(".gpx", "vide.gpx", "<gpx></gpx>");
  await voir("Ce fichier ne contient pas de trace GPX.");
  const importee = gpxFictif().replace("<trk>", "<trk><name>Boucle &amp; retour</name>");
  await choisirFichier(".gpx", "importee.gpx", importee);
  await voir("Boucle & retour");
  await voir("Altitudes du fichier reçu.");
  await voir("Courbes selon la distance");
  await cliquer("Calculer le dénivelé avec l'IGN");
  await voir("Altitudes de l'IGN.");
  await capture("10-trace-importee");
  await cliquer("Exporter en GPX");
  await voir("Boucle & retour.gpx");
  exiger(
    readFileSync(join(maison, "Downloads", "Boucle & retour.gpx"), "utf8").includes("Boucle &amp; retour"),
    "La trace exportée doit garder son nom.",
  );
  await js("document.querySelector('[name=course]').closest('details').open = true");
  await cliquer("Utiliser cette trace");
  await voir("Trace de la course Trail fictif");
  await cliquer("Supprimer");
  await voir("Boucle & retour supprimée.");
  await cliquer("Annuler la suppression");
  await voir("Fichier importé");
  etape("trace importée, dénivelé recalculé, exportée, liée à une course, suppression annulée");

  await cliquer("Dessiner un parcours");
  await voir("Nouveau parcours");
  await remplir({ lieu: "Lieu" });
  await cliquer("Chercher");
  await cliquer("Lieu fictif, 00000");
  await attendre(1200);
  // De vrais gestes de souris, en pixels depuis le milieu de la carte.
  const souris = async (...gestes) => {
    await js("document.querySelector('.carte').scrollIntoView({block:'center'})");
    const c = await js(
      "const r=document.querySelector('.carte').getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2]",
    );
    const actions = gestes.map((g) =>
      typeof g === "string"
        ? { type: g, button: 0 }
        : { type: "pointerMove", duration: 60, x: Math.round(c[0] + g[0]), y: Math.round(c[1] + g[1]) },
    );
    await wd("POST", `/session/${session}/actions`, {
      actions: [{ type: "pointer", id: "souris", parameters: { pointerType: "mouse" }, actions }],
    });
    await attendre(400);
  };
  const toucher = (x, y) => souris([x, y], "pointerDown", "pointerUp");
  const etapes = () => js("return document.querySelectorAll('.etape').length");
  await remplir({ nom_trace: "Dessin fictif" });
  await cliquer("Enregistrer le parcours");
  await voir("Pose au moins deux points");
  await toucher(-200, 100);
  await toucher(200, 100);
  await voir("il manque le moteur de tracé et la carte « Bassin parisien, Centre, Auvergne »");
  await cliquer("Télécharger");
  await voir("Distance");
  await voir("Dénivelé positif\n0 m");
  exiger((await etapes()) === 2, "Deux points attendus.");
  await toucher(100, 100);
  exiger((await etapes()) === 3, "Un clic sur la ligne ajoute un point au milieu.");
  await souris([100, 100], "pointerDown", [60, 40], [0, -100], "pointerUp");
  exiger((await etapes()) === 3, "Glisser un point n'en ajoute pas.");
  await voir("Point 2 sur 3");
  while (await js("return document.body.innerText.includes('Calcul en cours')")) await attendre(50);
  exiger(
    !(await js("return document.body.innerText.includes('Dénivelé positif\\n0 m')")),
    "Le point déplacé vers le nord doit faire monter le parcours.",
  );
  await cliquer("Aller en ligne droite jusqu'ici");
  await cliquer("Suivre les chemins jusqu'ici");
  await cliquer("Revenir au départ");
  exiger((await etapes()) === 4, "La boucle ajoute un point.");
  await cliquer("Annuler le dernier geste");
  exiger((await etapes()) === 3, "Annuler retire la boucle.");
  await remplir({ nom_trace: "Dessin fictif" });
  await capture("10-traceur");
  await cliquer("Enregistrer le parcours");
  await voir("Altitudes de l'IGN.");
  ign.muet = true;
  await cliquer("Modifier le parcours");
  await voir("Modifier Dessin fictif");
  await voir("l'IGN ne répond pas");
  exiger((await etapes()) === 3, "Les points doivent être retrouvés.");
  ign.muet = false;
  await cliquer("Annuler");
  await cliquer("Toutes les traces");
  await cliquer("Aujourd'hui");
  await deposer("importee.gpx", new TextEncoder().encode(importee));
  await voir("1 trace était déjà là.");
  await deposer("vide.gpx", new TextEncoder().encode("<gpx></gpx>"));
  await voir("vide.gpx : Ce fichier ne contient pas de trace GPX.");
  await voir("Dessinée dans Train-it");
  await cliquer("Réglages");
  await cliquer("Cartes");
  await voir("Bassin parisien, Centre, Auvergne, 3 Mo");
  await capture("10-cartes");
  etape("parcours dessiné : moteur et carte téléchargés, point ajouté, glissé, boucle annulée, IGN muet");

  await cliquer("Recherche et aide");
  await voir("Dérive cardiaque");
  // Un champ suivi par React ne voit une saisie que par l'écriture native, suivie de son évènement.
  const chercher = (texte) =>
    js(
      `const c=document.querySelector('[name=recherche]');
       Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(c,arguments[0]);
       c.dispatchEvent(new Event("input",{bubbles:true}))`,
      texte,
    );
  await chercher("zzz");
  await voir("Rien ne correspond.");
  await chercher("FICTIF juillet derive");
  await voir("Rien ne correspond.");
  await chercher("trail fictif");
  await capture("9-recherche");
  await js("document.querySelector('.liste .lien').click()");
  await voir("Voir la fiche");
  etape("recherche sans accents ni majuscules, lexique, ouverture du résultat");

  // Avance l'horloge de l'écran jusqu'à dimanche. La réouverture qui suit la remet à l'heure.
  await js(
    `const D=Date, ecart=((7-new D().getDay())%7)*864e5;
     window.Date=class extends D{constructor(...a){if(a.length)super(...a);else super(D.now()+ecart)} static now(){return D.now()+ecart}};
     window.dispatchEvent(new Event("focus"))`,
  );
  await cliquer("Aujourd'hui");
  await voir("Ta semaine du");
  await voir("Rien de particulier à surveiller.");
  await capture("4-resume");
  await cliquer("C'est lu");
  while (await js("return document.body.innerText.includes('Ta semaine du')")) await attendre(50);
  await cliquer("Moi");
  await voir("Mollet : 1 jour, jusqu'à 2 sur 10.");
  await capture("6-prevention");
  await remplir({ poids: 70 });
  await cliquer("Noter mon poids");
  await voir("70,0 kg, pesée du");
  await cliquer("Planning");
  await cliquer("Cette semaine");
  await cliquer("Semaine suivante");
  await voir("Manger et boire");
  await js("for (const d of document.querySelectorAll('.carte-seance details')) d.open = true");
  await voir("Pendant : eau selon ta soif.");
  await voir("Calculé pour 70 kg");
  await capture("3-nutrition");
  etape("poids noté, consignes de nutrition calculées pour chaque séance");
  etape("résumé du dimanche lu une fois, douleur suivie par zone");

  await cliquer("Réglages");
  await cliquer("Connexions");
  await voir("Pose tes questions à Claude");
  const refus = await demanderAClaude("planning", {});
  exiger(refus.isError && refus.content[0].text.includes("coupé"), "Sans accord, Claude ne lit rien.");
  await cliquer("Autoriser et installer dans Claude");
  await voir("Termine l'installation dans l'app Claude.");
  exiger(readdirSync(join(donnees, "claude")).includes("Train-it.mcpb"), "L'extension doit être fabriquée.");
  const planning = JSON.parse((await demanderAClaude("planning", {})).content[0].text);
  exiger(planning.seances.length > 0, "Claude doit voir les séances prévues.");
  await demanderAClaude("proposer_changement", {
    action: "ajouter",
    jour: jour(40),
    raison: "Ces essais sont fictifs.",
    contenu: {
      type: "endurance",
      titre: "Séance de Claude",
      blocs: [{ nom: "facile", duree_s: 1500, effort_min: 2, effort_max: 4 }],
    },
  });
  await cliquer("Aujourd'hui");
  await voir("Raison donnée par Claude : Ces essais sont fictifs.");
  await capture("11-proposition");
  await cliquer("Ajouter au planning");
  while (await js("return document.body.innerText.includes('Claude propose')")) await attendre(50);
  const apres = JSON.parse((await demanderAClaude("planning", { du: jour(40), au: jour(40) })).content[0].text);
  exiger(apres.seances[0]?.titre === "Séance de Claude", "La séance acceptée doit être dans le planning.");
  exiger(apres.propositions_en_attente.length === 0, "La proposition est réglée.");
  await cliquer("Réglages");
  await cliquer("Connexions");
  await voir("Dernière lecture par Claude");
  await capture("8-claude");
  await cliquer("Couper l'accès de Claude");
  await voir("Pose tes questions à Claude");
  exiger((await demanderAClaude("courses", {})).isError, "L'accès coupé l'est tout de suite.");
  etape("Claude lit le planning, sa proposition attend l'accord, l'accès se coupe");

  await fermer();
  await ouvrir();
  await voir("dans 200 jours");
  await voir("Faite");
  await cliquer("Réglages");
  await cliquer("À propos");
  await voir("Ouverture en");
  const ms = Number((await js("return document.body.innerText")).match(/Ouverture en (\d+) ms/)[1]);
  etape(`tout est retrouvé après fermeture ; ouverture en ${ms} ms (machine de test)`);
  await fermer();

  // Base abîmée : l'app s'ouvre sur l'écran de secours et la sauvegarde répare tout.
  for (const f of ["train-it.db-wal", "train-it.db-shm"]) rmSync(join(donnees, f), { force: true });
  writeFileSync(join(donnees, "train-it.db"), Buffer.alloc(20_000, 7));
  await ouvrir();
  await voir("Tes données ne peuvent pas être ouvertes");
  await remplir({ dossier: join(cloud, "Train-it") });
  await cliquer("Chercher dans ce dossier");
  await voir("Phrase de récupération");
  await capture("7-secours");
  await remplir({ phrase });
  await cliquer("Restaurer");
  await voir("dans 200 jours");
  etape("base abîmée réparée depuis la sauvegarde");

  await cliquer("Réglages");
  await cliquer("Données et sauvegarde");
  await cliquer("Exporter mes données");
  await voir("Export terminé");
  const exporte = readdirSync(join(maison, "Downloads")).find((n) => n.startsWith("Train-it "));
  const lu = JSON.parse(readFileSync(join(maison, "Downloads", exporte, "donnees.json"), "utf8"));
  exiger(lu.sorties.length === 1 && lu.courses.length === 1, "L'export doit contenir la sortie et la course.");
  exiger(
    readdirSync(join(maison, "Downloads", exporte, "originaux")).length === 2,
    "L'export doit avoir les fichiers.",
  );
  await js("document.querySelector('[name=sauvegardes]').closest('details').open = true");
  await capture("8-donnees");
  await remplir({ confirmation: "non" });
  await cliquer("Tout effacer");
  await voir("Écris le mot supprimer");
  await js("document.querySelector('[name=sauvegardes]').click()");
  await remplir({ confirmation: "supprimer" });
  await cliquer("Tout effacer");
  await voir("Tes données sont effacées de ce Mac.");
  exiger(!readdirSync(donnees).includes("originaux"), "Les fichiers reçus doivent être effacés.");
  exiger(readdirSync(join(cloud, "Train-it")).length === 0, "Les sauvegardes doivent être effacées.");
  await cliquer("Repartir de zéro");
  await voir("Commencer");
  etape("export complet, puis tout effacé après confirmation");

  // Première ouverture complète, jusqu'à la première semaine gardée.
  await cliquer("Commencer");
  await cliquer("Remplir à la main");
  await voir("Nouvelle course");
  await remplir({ nom: "Trail fictif", jour: jour(200), distance: 50 });
  await cliquer("Enregistrer");
  await voir("Préparation courte");
  await capture("1-ta-course");
  await cliquer("Continuer");
  await voir("Étape 2 sur 6");
  await remplir(NIVEAU);
  await js("document.querySelector('[name=habituelle]').dispatchEvent(new Event('input',{bubbles:true}))");
  await voir("Environ 30,0 km par semaine, à 6 min 30 par km.");
  await capture("1-ton-niveau");
  await cliquer("Continuer");
  await voir("Étape 3 sur 6");
  await remplir({ douleur: 0, alerte: "non" });
  await capture("1-ta-sante");
  await cliquer("Continuer");
  await voir("Étape 4 sur 6");
  await capture("1-tes-jours");
  await cliquer("Voir ma première semaine");
  await voir("Étape 5 sur 6");
  await voir("Garder cette semaine");
  await capture("1-ta-semaine");
  const nombre = () => js("return document.querySelectorAll('.semaine article').length");
  const proposees = await nombre();
  await cliquer("Retirer");
  await voir("Revenir à la proposition");
  exiger((await nombre()) === proposees - 1, "La séance retirée doit disparaître.");
  await cliquer("Revenir à la proposition");
  while ((await nombre()) !== proposees) await attendre(50);
  await cliquer("Garder cette semaine");
  await voir("Étape 6 sur 6");
  await capture("1-proteger");
  await cliquer("Terminer, sauvegarder plus tard");
  await voir("Pour bien démarrer");
  await voir("Tes données n'ont pas encore de sauvegarde");
  await capture("1-bien-demarrer");
  await cliquer("Ne plus montrer");
  etape("première ouverture complète : semaine ajustée et gardée, puis conseils du jour");

  await cliquer("Planning");
  await cliquer("Ajouter une séance");
  await remplir({ jour: jour(-9) });
  await cliquer("Enregistrer");
  while (await js("return !!document.querySelector('[name=bloc_nom_0]')")) await attendre(50);
  await js("window.location.reload()");
  await voir("Content de te revoir");
  await capture("10-retour");
  await cliquer("Reprendre en douceur");
  await voir("Proposer la semaine");
  await cliquer("Aujourd'hui");
  await voir("Ton état");
  exiger(!(await js("return document.body.innerText.includes('Content de te revoir')")), "La question est réglée.");
  etape("retour après une absence : raison demandée, reprise progressive");
  await fermer();
} catch (e) {
  console.error(`ÉCHEC ${e.message}`);
  if (session) await capture("echec").catch(() => {});
  process.exitCode = 1;
} finally {
  process.kill(-pilote.pid);
  serveur.close();
  serveur.closeAllConnections();
}
