/** Base en mémoire avec les vraies évolutions de l'app. Les garanties d'écriture sont testées côté Rust. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { type Base, nouvelId } from "../src/index.ts";

const EVOLUTIONS = new URL("../../../apps/mac/src-tauri/migrations/", import.meta.url);

export function baseMemoire(): Base & { db: DatabaseSync } {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync(EVOLUTIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync(new URL(f, EVOLUTIONS), "utf8"));
  }
  db.exec(
    "INSERT INTO appareils VALUES ('a', 'Mac', ''); INSERT INTO profils VALUES ('p', '', '', 'a', NULL, NULL, NULL); INSERT INTO reglages_locaux VALUES ('profil', 'p')",
  );
  const originaux = new Map<string, Uint8Array>();
  let horloge = 0;
  const sql = (v: unknown) =>
    (typeof v === "boolean" ? Number(v) : typeof v === "object" && v !== null ? JSON.stringify(v) : v) as string;

  return {
    db,
    lire: async <T>(q: string, p: (string | number | null)[] = []) =>
      db
        .prepare(q)
        .all(...p)
        .map((l) => ({ ...l })) as T[],
    courbes: async (id) => {
      const o = db.prepare("SELECT donnees FROM courbes WHERE sortie_id = ?").get(id)!.donnees as Uint8Array;
      return o.slice().buffer as ArrayBuffer;
    },
    rangerOriginal: async (nom, o) => {
      const empreinte = createHash("sha256").update(o).digest("hex");
      const deja_recu = originaux.has(empreinte);
      originaux.set(empreinte, o);
      if (!deja_recu) db.prepare("INSERT INTO originaux VALUES (?, ?, ?, '')").run(empreinte, nom, o.length);
      return { empreinte, deja_recu };
    },
    lireOriginal: async (e) => originaux.get(e)!.slice().buffer as ArrayBuffer,
    ecrire: async (ops) => {
      db.exec("BEGIN");
      try {
        const ids = ops.map((o) => {
          const le = new Date(Date.UTC(2030, 0, 1) + horloge++).toISOString();
          if (o.action === "courbes") {
            db.prepare("INSERT OR REPLACE INTO courbes VALUES (?, ?)").run(
              o.sortie_id,
              Buffer.from(o.base64, "base64"),
            );
            return o.sortie_id;
          }
          if (o.action === "indicateur") {
            db.prepare("INSERT OR REPLACE INTO indicateurs VALUES (?, ?, ?, ?, ?)").run(
              o.sortie_id,
              o.nom,
              o.version,
              JSON.stringify(o.valeur),
              le,
            );
            return o.sortie_id;
          }
          if (o.action !== "enregistrer") {
            db.prepare(`UPDATE ${o.table} SET supprime_le = ? WHERE id = ?`).run(
              o.action === "supprimer" ? le : null,
              o.id,
            );
            return o.id;
          }
          const id = o.id ?? nouvelId();
          const noms = Object.keys(o.champs);
          const valeurs = Object.values(o.champs).map(sql);
          if (db.prepare(`SELECT 1 FROM ${o.table} WHERE id = ?`).get(id)) {
            db.prepare(`UPDATE ${o.table} SET ${[...noms, "modifie_le"].map((n) => `${n} = ?`)} WHERE id = ?`).run(
              ...valeurs,
              le,
              id,
            );
          } else {
            const tous = ["id", "profil_id", "cree_le", "modifie_le", "appareil_id", ...noms];
            db.prepare(`INSERT INTO ${o.table} (${tous}) VALUES (${tous.map(() => "?")})`).run(
              id,
              "p",
              le,
              le,
              "a",
              ...valeurs,
            );
          }
          return id;
        });
        db.exec("COMMIT");
        return ids;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
