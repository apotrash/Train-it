import { Message } from "../ui/index.tsx";

/** `null` : macOS n'a pas répondu, et l'app ne le devine pas. */
export function Chiffrement({ actif }: { actif: boolean | null }) {
  if (actif) return <p>Le disque de ce Mac est chiffré.</p>;
  return (
    <Message>
      {actif === null
        ? "Impossible de savoir si le disque de ce Mac est chiffré. Vérifie que FileVault est activé"
        : "Le disque de ce Mac n'est pas chiffré. Active FileVault"}{" "}
      dans Réglages Système, Confidentialité et sécurité.
    </Message>
  );
}
