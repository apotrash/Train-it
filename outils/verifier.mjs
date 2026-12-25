/** Vérification complète. Un travail n'est fini que si tout passe. */
import { spawn } from "node:child_process";
import { join } from "node:path";

const RACINE = join(import.meta.dirname, "..");
const RUST = join(RACINE, "apps/mac/src-tauri");
const lancer = (nom, commande, cwd = RACINE) =>
  new Promise((fin) => {
    const debut = Date.now();
    const p = spawn(commande, { cwd, shell: true });
    let sortie = "";
    p.stdout.on("data", (d) => (sortie += d));
    p.stderr.on("data", (d) => (sortie += d));
    p.on("close", (code) => {
      console.log(`${code === 0 ? "ok   " : "ÉCHEC"} ${nom} (${((Date.now() - debut) / 1000).toFixed(1)} s)`);
      if (code !== 0) console.log(sortie);
      fin(code === 0);
    });
  });

const bilan = await Promise.all([
  lancer("format et règles", "pnpm exec biome check ."),
  lancer("couches", "node outils/verifier-couches.mjs"),
  lancer("types", "pnpm exec tsc -p tsconfig.json"),
  lancer("tests des calculs et des données", "pnpm exec vitest run"),
  lancer("format Rust", "cargo fmt --check", RUST),
  // L'interface est intégrée à l'app : elle doit exister avant la compilation de Rust.
  lancer("interface", "pnpm --filter @train-it/mac exec vite build").then(
    async (ok) =>
      ok &&
      (await lancer("règles Rust", "cargo clippy --locked --all-targets -- -D warnings", RUST)) &&
      (await lancer("tests Rust", "cargo test --locked", RUST)),
  ),
]);
process.exit(bilan.every(Boolean) ? 0 : 1);
