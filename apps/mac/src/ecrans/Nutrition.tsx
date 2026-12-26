import { type Consignes, consignes, type Dose, type Jour, type Seance, SOURCES_NUTRITION } from "@train-it/domaine";
import { reperesNutrition } from "@train-it/donnees";
import { base } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { dateLongue, litres } from "../textes.ts";
import { Discret, Message, Repli, Selon } from "../ui/index.tsx";

/** Consignes d'une séance, repliées : la séance passe d'abord. */
export function Nutrition({ s, jour }: { s: Seance; jour: Jour }) {
  const r = useRequete(`nutrition:${jour}`, () => reperesNutrition(base, jour));
  return (
    <Repli titre="Manger et boire">
      <Selon de={r}>
        {(d) => {
          const c = consignes(s, d.poids?.kg ?? null, d.palier.g_h);
          return (
            <>
              <p>Avant : {avant(c)}</p>
              <p>Pendant : {pendant(c)}</p>
              {c.pendant && (
                <p>
                  À emporter : {c.pendant.total_g} g de glucides, à lire sur les emballages
                  {c.boisson_ml && `, et de ${litres(c.boisson_ml.de)} à ${litres(c.boisson_ml.a)} de boisson`}.
                  {c.salee && " Prends une boisson salée."}
                </p>
              )}
              {c.boisson_ml && (
                <Discret>
                  Ce volume sert à remplir ton sac, pas à être fini. Boire trop est dangereux : maux de tête, nausées ou
                  confusion après avoir beaucoup bu, arrête de boire et appelle le 112.
                </Discret>
              )}
              <p>Après : {apres(c)}</p>
              {c.pendant && (
                <Discret>
                  Palier de {d.palier.g_h} g par heure : {d.palier.reussis} sur {d.palier.requis} sorties réussies. Note
                  ce que tu as pris et ta digestion après chaque sortie longue, le palier s'ajuste.
                </Discret>
              )}
              {d.traitements && (
                <Message>Tu as noté un traitement : demande l'avis de ton médecin avant de suivre ces repères.</Message>
              )}
              {d.allergies && <Discret>Allergies notées : {d.allergies}. Vérifie chaque produit.</Discret>}
              {d.regime && <Discret>Régime noté : {d.regime}. À toi d'adapter les aliments.</Discret>}
              <Discret>
                {d.poids
                  ? `Calculé pour ${d.poids.kg.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} kg, pesée du ${dateLongue(d.poids.jour)}.`
                  : "Ajoute ton poids dans Moi pour voir les quantités en grammes."}{" "}
                Repères généraux pour un adulte en bonne santé, pas un avis médical.
              </Discret>
              <Repli titre="Sources">
                {c.sources.map((n) => (
                  <Discret key={n}>
                    {SOURCES_NUTRITION[n].titre}, {SOURCES_NUTRITION[n].page}, lu le{" "}
                    {dateLongue(SOURCES_NUTRITION[n].lu_le)}.
                  </Discret>
                ))}
              </Repli>
            </>
          );
        }}
      </Selon>
    </Repli>
  );
}

const dose = (d: Dose, quoi: string) => {
  const v = (n: number) => n.toLocaleString("fr-FR");
  const combien = d.de === d.a ? `environ ${v(d.de)}` : `${v(d.de)} à ${v(d.a)}`;
  return `${combien} g de ${quoi}${d.par_kg ? " par kilo de poids" : ""}`;
};

function avant(c: Consignes): string {
  if (!c.avant) return "repas normal, et une collation si tu as faim.";
  const { de, a } = c.avant.heures;
  return `${dose(c.avant, "glucides")}, ${de === a ? `${de} h avant ou plus` : `${de} à ${a} h avant`}. Rien de nouveau si c'est une course.`;
}
function pendant(c: Consignes): string {
  return c.pendant
    ? `${c.pendant.par_heure_g} g de glucides par heure, et à boire selon ta soif.`
    : "eau selon ta soif.";
}
function apres({ apres: { glucides, proteines } }: Consignes): string {
  return `repas avec ${glucides ? `${dose(glucides, "glucides")} et ` : ""}${dose(proteines, "protéines")}.`;
}
