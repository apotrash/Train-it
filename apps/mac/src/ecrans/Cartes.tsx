/** Moteur de tracé et cartes gardées sur ce Mac. */
import { useItineraires } from "../systeme/itineraires.ts";
import { itineraires } from "../systeme/pont.ts";
import { instant, megaoctets, texteCarte, ZONES_FRANCE } from "../textes.ts";
import { Bloc, Bouton, Discret, Ligne, Liste, Message, Progression } from "../ui/index.tsx";

export const SOURCES =
  "Chemins : contributeurs d'OpenStreetMap. Itinéraires : BRouter. Fond de carte et altitudes : IGN.";

type Suivi = ReturnType<typeof useItineraires>;

/** Ce qui manque pour tracer ici, avec le bouton qui l'installe. */
export function Telechargement({ suivi, zones }: { suivi: Suivi; zones: readonly string[] }) {
  const { etat, telecharger } = suivi;
  if (!etat) return null;
  if (etat.en_cours) return <EnCours en_cours={etat.en_cours} />;
  const quoi = [!etat.moteur && "le moteur de tracé", ...zones.map((z) => `la carte « ${texteCarte(z)} »`)];
  return (
    <>
      <Message>Pour suivre les chemins, il manque {quoi.filter(Boolean).join(" et ")}.</Message>
      <Discret>
        {!etat.moteur && "Le moteur pèse environ 50 Mo. "}
        {zones.length > 0 && "Une carte pèse de 60 à 260 Mo. "}
        Tout reste ensuite sur ce Mac.
      </Discret>
      <div>
        <Bouton principal onClick={() => telecharger(zones)}>
          Télécharger
        </Bouton>
      </div>
    </>
  );
}

function EnCours({ en_cours: e }: { en_cours: NonNullable<NonNullable<Suivi["etat"]>["en_cours"]> }) {
  const quoi = e.zone === null ? "Moteur de tracé" : texteCarte(e.zone);
  const combien = `${megaoctets(e.recus)}${e.total === null ? "" : ` sur ${megaoctets(e.total)}`}`;
  return (
    <Ligne>
      <Progression libelle={`${quoi} : ${combien}`} part={e.total ? e.recus / e.total : null} />
      <Bouton onClick={itineraires.abandonner}>Abandonner</Bouton>
    </Ligne>
  );
}

export function Cartes() {
  const suivi = useItineraires();
  const { etat, telecharger, supprimer } = suivi;
  if (!etat) return <Discret>Chargement</Discret>;
  const absentes = Object.keys(ZONES_FRANCE).filter((z) => etat.zones.every((x) => x.nom !== z));
  return (
    <>
      <Bloc titre="Cartes gardées sur ce Mac">
        <p>
          {etat.moteur
            ? "Le moteur de tracé est installé."
            : "Le moteur de tracé n'est pas installé. Il viendra avec ta première carte."}
        </p>
        {etat.en_cours && <EnCours en_cours={etat.en_cours} />}
        {etat.zones.length === 0 && <Discret>Aucune carte pour le moment.</Discret>}
        <Liste
          elements={etat.zones.map((z) => ({ ...z, id: z.nom }))}
          rendu={(z) => (
            <Ligne>
              <p>
                {texteCarte(z.nom)}, {megaoctets(z.octets)}, reçue le {instant(z.recue_le)}
              </p>
              <Bouton onClick={() => telecharger([z.nom])}>Mettre à jour</Bouton>
              <Bouton onClick={() => supprimer(z.nom)}>Supprimer</Bouton>
            </Ligne>
          )}
        />
        <Discret>Les chemins changent peu : une mise à jour de temps en temps suffit. {SOURCES}</Discret>
      </Bloc>
      {absentes.length > 0 && (
        <Bloc titre="Ajouter une carte">
          <Liste
            elements={absentes.map((id) => ({ id }))}
            rendu={({ id }) => (
              <Ligne>
                <p>{texteCarte(id)}</p>
                <Bouton onClick={() => telecharger([id])}>Télécharger</Bouton>
              </Ligne>
            )}
          />
        </Bloc>
      )}
    </>
  );
}
