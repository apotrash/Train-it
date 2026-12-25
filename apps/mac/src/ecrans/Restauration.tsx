import { useState } from "react";
import { type Copie, sauvegarde } from "../systeme/pont.ts";
import { relireTout, useRequete } from "../systeme/requetes.ts";
import { dateLongue } from "../textes.ts";
import { Champ, Choix, Discret, Formulaire, Page, Selon } from "../ui/index.tsx";

export function Restauration() {
  const [dossier, setDossier] = useState<string | null>(null);
  const [fait, setFait] = useState(false);
  const r = useRequete(`copies:${dossier ?? ""}`, () => sauvegarde.copies(dossier));
  if (fait) return <p role="status">Sauvegarde restaurée. Les anciennes données ont été mises de côté.</p>;
  const nom = (c: Copie) =>
    `${dateLongue(c.jour)} ${c.jour.slice(0, 4)}, ${Math.max(1, Math.round(c.octets / 1e6))} Mo`;
  return (
    <div className="pile">
      <Selon de={r} vide={<p>Aucune sauvegarde trouvée ici.</p>}>
        {(copies) => (
          <Formulaire
            action="Restaurer"
            envoyer={async (f) => {
              await sauvegarde.restaurer(String(f.get("copie")), String(f.get("phrase")));
              setFait(true);
              relireTout();
            }}
          >
            <Choix
              nom="copie"
              libelle="Sauvegarde"
              options={Object.fromEntries(copies.map((c) => [c.fichier, nom(c)]))}
            />
            <Champ nom="phrase" libelle="Phrase de récupération" requis />
            <Discret>Les données actuelles seront remplacées. Une copie est gardée sur ce Mac.</Discret>
          </Formulaire>
        )}
      </Selon>
      <Formulaire
        action="Chercher dans ce dossier"
        envoyer={async (f) => setDossier(String(f.get("dossier")).trim() || null)}
      >
        <Champ nom="dossier" libelle="Autre dossier (chemin complet)" />
      </Formulaire>
    </div>
  );
}

/** Seul écran affiché quand la base est abîmée. Rien n'est écrit avant une restauration. */
export const Secours = () => (
  <Page titre="Tes données ne peuvent pas être ouvertes">
    <p>Train-it n'écrit plus rien, pour ne rien aggraver. Choisis une sauvegarde pour repartir.</p>
    <Restauration />
  </Page>
);
