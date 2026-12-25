import { useState } from "react";
import { claude, codeErreur } from "../systeme/pont.ts";
import { useRequete } from "../systeme/requetes.ts";
import { instant, texteErreur } from "../textes.ts";
import { Bloc, Bouton, Discret, Ligne, Message, Selon } from "../ui/index.tsx";

export function ClaudeSurMac() {
  const r = useRequete("claude", claude.etat);
  const [message, setMessage] = useState<string | null>(null);
  const autoriser = async () => {
    setMessage(null);
    try {
      await claude.autoriser();
      setMessage("Termine l'installation dans l'app Claude. Demande-lui ensuite : que dois-je faire demain ?");
    } catch (e) {
      setMessage(texteErreur(codeErreur(e)));
    }
  };
  return (
    <Bloc titre="Ton compte Claude">
      <Selon de={r}>
        {(s) => (
          <>
            <p>
              {s.autorise
                ? "L'app Claude de ce Mac peut lire ton planning, tes sorties, ta récupération, ton poids et tes courses."
                : "Pose tes questions à Claude avec ton propre compte, sans clé ni frais d'API. Il faut l'app Claude sur ce Mac."}
            </p>
            <Discret>
              Ce que Claude lit pour te répondre part chez Anthropic, avec ta conversation. Il ne voit ni tes traces, ni
              tes clés, et ne peut rien supprimer. Il peut noter un ressenti. Une séance qu'il propose attend ton accord
              dans Aujourd'hui.
            </Discret>
            {s.autorise && s.dernier_acces && (
              <Discret>Dernière lecture par Claude : {instant(s.dernier_acces)}.</Discret>
            )}
            <Ligne>
              <Bouton principal={!s.autorise} onClick={autoriser}>
                {s.autorise ? "Installer à nouveau dans Claude" : "Autoriser et installer dans Claude"}
              </Bouton>
              {s.autorise && (
                <Bouton onClick={() => claude.couper().then(() => setMessage(null))}>Couper l'accès de Claude</Bouton>
              )}
            </Ligne>
          </>
        )}
      </Selon>
      {message && <Message>{message}</Message>}
    </Bloc>
  );
}
