import { useState } from "react";
import { donnees } from "../systeme/pont.ts";
import { Bloc, Bouton, Case, Champ, Discret, Formulaire, Ligne, Message, Repli } from "../ui/index.tsx";

export function MesDonnees() {
  const [dossier, setDossier] = useState<string | null>(null);
  const [efface, setEfface] = useState<{ prevenu: boolean } | null>(null);
  if (efface) {
    return (
      <Bloc titre="Mes données">
        <p>Tes données sont effacées de ce Mac.</p>
        {!efface.prevenu && (
          <Message>Google n'a pas pu être prévenu. Retire aussi l'accès sur myaccount.google.com/connections.</Message>
        )}
        <Ligne>
          <Bouton principal onClick={() => window.location.reload()}>
            Repartir de zéro
          </Bouton>
        </Ligne>
      </Bloc>
    );
  }
  return (
    <Bloc titre="Mes données">
      <p>L'export met toutes tes données et tes fichiers d'origine dans un dossier de Téléchargements.</p>
      <Discret>Ces fichiers ne sont pas chiffrés : garde-les pour toi.</Discret>
      <Ligne>
        <Bouton onClick={async () => setDossier(await donnees.exporter())}>Exporter mes données</Bouton>
      </Ligne>
      {dossier && <p role="status">Export terminé : {dossier}</p>}
      <Repli titre="Tout effacer">
        <p>
          Tes sorties, ton plan, tes courses, ton profil et tes clés seront effacés de ce Mac. Il n'y a pas de retour en
          arrière sans sauvegarde.
        </p>
        <Formulaire
          action="Tout effacer"
          envoyer={async (f) => {
            if (String(f.get("confirmation")).trim().toLowerCase() !== "supprimer")
              throw { code: "confirmation_absente" };
            setEfface({ prevenu: await donnees.supprimer(f.get("sauvegardes") !== null) });
          }}
        >
          <Case nom="sauvegardes" libelle="Effacer aussi mes sauvegardes chiffrées" />
          <Discret>iCloud garde les fichiers effacés 30 jours dans Suppressions récentes.</Discret>
          <Champ nom="confirmation" libelle="Écris supprimer pour confirmer" requis />
        </Formulaire>
      </Repli>
    </Bloc>
  );
}
