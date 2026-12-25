/**
 * Règles d'architecture que le compilateur ne voit pas (voir docs/architecture.md).
 * Écrans -> données -> domaine. Aucune couche n'est sautée, aucune ne remonte.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const RACINE = join(import.meta.dirname, "..");
const REGLES = [
  { ou: "packages/domaine/src", interdit: /from "(?!\.\/)/, dit: "le domaine n'importe rien d'extérieur" },
  {
    ou: "packages/domaine/src",
    interdit: /\b(document|window|fetch|localStorage|Date\.now|new Date\(\))/,
    dit: "le domaine ne lit ni l'écran, ni le réseau, ni l'heure",
  },
  {
    ou: "packages/donnees/src",
    interdit: /from "(?!\.\/|@train-it\/domaine")/,
    dit: "les données ne dépendent que du domaine",
  },
  {
    ou: "packages/donnees/src",
    interdit: /\b(document|window|fetch)\b/,
    dit: "les données ne connaissent ni l'écran ni le réseau",
  },
  { ou: "apps/mac/src", sauf: /systeme\/pont\.ts$/, interdit: /@tauri-apps/, dit: "seul systeme/pont.ts parle à Rust" },
  {
    ou: "apps/mac/src",
    sauf: /systeme\//,
    interdit: /\.(lire|ecrire)\(\s*["'`[]/,
    dit: "les écrans passent par @train-it/donnees, sans SQL",
    exception: /base\.lire\("SELECT 1"\)/,
  },
  {
    ou: "apps/mac/src/ecrans",
    interdit: /from "\.\.\/ui\/(?!index\.tsx")/,
    dit: "les écrans prennent les pièces dans ui/index.tsx",
  },
  {
    ou: "apps/mac/src",
    sauf: /styles\/variables\.css$/,
    interdit: /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i,
    dit: "les couleurs viennent de styles/variables.css",
  },
];

function* fichiers(dossier) {
  for (const f of readdirSync(join(RACINE, dossier), { withFileTypes: true })) {
    const chemin = `${dossier}/${f.name}`;
    if (f.isDirectory()) yield* fichiers(chemin);
    else if (/\.(tsx?|css)$/.test(f.name)) yield chemin;
  }
}

let fautes = 0;
for (const { ou, sauf, interdit, exception, dit } of REGLES) {
  for (const chemin of fichiers(ou)) {
    if (sauf?.test(chemin)) continue;
    readFileSync(join(RACINE, chemin), "utf8")
      .split("\n")
      .forEach((ligne, i) => {
        if (/^\s*(\*|\/\/|\/\*)/.test(ligne) || !interdit.test(ligne) || exception?.test(ligne)) return;
        console.error(`${chemin}:${i + 1} ${dit}\n    ${ligne.trim()}`);
        fautes++;
      });
  }
}
if (fautes > 0) process.exit(1);
console.log("Couches respectées.");
