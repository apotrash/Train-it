/** Ce que Claude propose pour le planning. Rien ne change sans l'accord donné ici. */
import { accepter, type Examen, examiner, type NouvelleSeance, type PropositionClaude } from "@train-it/donnees";
import { useState } from "react";
import { moment } from "../systeme/moment.ts";
import { base, claude, codeErreur } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { dateLongue, duree, heure, km, texteAlerte, texteErreur } from "../textes.ts";
import { Bloc, Bouton, Discret, Ligne, Message } from "../ui/index.tsx";
import { Contenu } from "./EditeurSeance.tsx";

type Presentee = { p: PropositionClaude; examen: Examen | null };

async function presentees(): Promise<Presentee[]> {
  const depots = (await claude.depots()).filter((d) => d.type === "proposition");
  return Promise.all(depots.map(async (p) => ({ p, examen: await examiner(base, p, moment()) })));
}

export function Propositions() {
  const r = useRequete("propositions", presentees);
  if (r.etat !== "pret") return null;
  return r.donnees.map((x) => <Proposition key={x.p.id} {...x} />);
}

const TITRES = {
  ajouter: "Claude propose une séance",
  modifier: "Claude propose un changement",
  retirer: "Claude propose de retirer une séance",
};
const ACTIONS = { ajouter: "Ajouter au planning", modifier: "Accepter le changement", retirer: "Retirer la séance" };

const resumer = (s: NouvelleSeance) =>
  [
    s.titre,
    dateLongue(s.jour),
    ...(s.debut_utc ? [heure(s.debut_utc)] : []),
    duree(s.duree_s),
    ...(s.distance_m === null ? [] : [km(s.distance_m)]),
  ].join(", ");

function Proposition({ p, examen }: Presentee) {
  const [erreur, setErreur] = useState<string | null>(null);
  const bloquee = examen?.alertes.some((a) => a.bloque);
  const oui = async () => {
    try {
      await accepter(base, p, moment());
      await claude.retirer(p.id);
    } catch (e) {
      setErreur(texteErreur(codeErreur(e)));
    }
  };
  return (
    <Bloc titre={TITRES[p.action]}>
      {examen?.avant && (
        <p>
          {p.action === "modifier" && "Prévu : "}
          {resumer(examen.avant)}
        </p>
      )}
      {examen?.apres && (
        <>
          <p>
            {p.action === "modifier" && "Proposé : "}
            {resumer(examen.apres)}
          </p>
          {p.contenu && <Contenu blocs={examen.apres.blocs} />}
        </>
      )}
      <Discret>Raison donnée par Claude : {p.raison}</Discret>
      {!examen && <Message>{texteErreur("proposition_perimee")}</Message>}
      {examen?.alertes.map((a) => (
        <Message key={a.regle}>{texteAlerte(a)}</Message>
      ))}
      {erreur && <Message>{erreur}</Message>}
      <Ligne>
        {examen && !bloquee && (
          <Bouton principal onClick={oui}>
            {ACTIONS[p.action]}
          </Bouton>
        )}
        <Bouton onClick={() => claude.retirer(p.id)}>{examen ? "Refuser" : "Retirer cette proposition"}</Bouton>
      </Ligne>
    </Bloc>
  );
}
