/**
 * Pièces provisoires de l'interface, sans parti pris visuel.
 * Les écrans n'utilisent que ces exports : remplacer ce dossier suffit pour poser le design system.
 */
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { codeErreur } from "../systeme/pont.ts";
import type { Requete } from "../systeme/requetes.ts";
import { texteErreur } from "../textes.ts";

type Enfants = { children?: ReactNode };

export const Page = ({ titre, action, children }: Enfants & { titre: string; action?: ReactNode }) => (
  <div className="pile">
    <div className="ligne entre">
      <h1>{titre}</h1>
      {action}
    </div>
    {children}
  </div>
);

export const Bloc = ({ titre, children }: Enfants & { titre?: string }) => (
  <section className="bloc pile">
    {titre && <h2>{titre}</h2>}
    {children}
  </section>
);

export const Ligne = ({ children }: Enfants) => <div className="ligne">{children}</div>;
export const Discret = ({ children }: Enfants) => <p className="discret">{children}</p>;
export const Message = ({ children }: Enfants) => (
  <p className="alerte" role="alert">
    {children}
  </p>
);

type PropsBouton = Enfants & { onClick?: () => unknown; principal?: boolean; envoi?: boolean };
/** Pendant l'action, un second clic est ignoré. Une erreur s'affiche sous le bouton. */
export function Bouton({ onClick, principal, envoi, children }: PropsBouton) {
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const agir = async () => {
    if (!onClick || occupe) return;
    setOccupe(true);
    setErreur(null);
    try {
      await onClick();
    } catch (e) {
      console.error(e);
      setErreur(texteErreur(codeErreur(e)));
    } finally {
      setOccupe(false);
    }
  };
  return (
    <>
      <button
        type={envoi ? "submit" : "button"}
        className={`bouton${principal ? " principal" : ""}`}
        aria-busy={occupe}
        onClick={agir}
      >
        {children}
      </button>
      {erreur && <Message>{erreur}</Message>}
    </>
  );
}

type PropsChamp = { nom: string; libelle: string; valeur?: string | number | null };
export function Champ({
  nom,
  libelle,
  valeur,
  ...reste
}: PropsChamp & { type?: string; min?: number | string; max?: number; step?: number | "any"; requis?: boolean }) {
  const { requis, ...attributs } = reste;
  const id = useId();
  return (
    <label className="champ" htmlFor={id}>
      {libelle}
      <input id={id} name={nom} defaultValue={valeur ?? ""} required={requis} autoComplete="off" {...attributs} />
    </label>
  );
}

export function ZoneTexte({ nom, libelle, valeur, requis }: PropsChamp & { requis?: boolean }) {
  const id = useId();
  return (
    <label className="champ" htmlFor={id}>
      {libelle}
      <textarea id={id} name={nom} defaultValue={valeur ?? ""} required={requis} rows={4} />
    </label>
  );
}

/** Bouton qui ouvre le choix d'un fichier. */
export function Fichier({
  accepte,
  choisir,
  children,
}: Enfants & { accepte: string; choisir: (f: File) => Promise<unknown> }) {
  const champ = useRef<HTMLInputElement>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const prendre = async () => {
    const f = champ.current?.files?.[0];
    if (champ.current) champ.current.value = "";
    if (!f) return;
    setErreur(null);
    try {
      await choisir(f);
    } catch (e) {
      console.error(e);
      setErreur(texteErreur(codeErreur(e)));
    }
  };
  return (
    <>
      <input ref={champ} type="file" accept={accepte} hidden onChange={prendre} />
      <Bouton onClick={() => champ.current?.click()}>{children}</Bouton>
      {erreur && <Message>{erreur}</Message>}
    </>
  );
}

export const Repli = ({ titre, children }: Enfants & { titre: string }) => (
  <details>
    <summary>{titre}</summary>
    <div className="pile">{children}</div>
  </details>
);

type PropsChoix = PropsChamp & { options: Record<string, string>; changer?: (v: string) => void; requis?: boolean };
/** `changer` : pour un choix qui agit tout de suite. `requis` : refuse une option vide. */
export function Choix({ nom, libelle, valeur, options, changer, requis }: PropsChoix) {
  const id = useId();
  return (
    <label className="champ" htmlFor={id}>
      {libelle}
      <select
        id={id}
        name={nom}
        defaultValue={valeur ?? undefined}
        required={requis}
        onChange={(e) => changer?.(e.target.value)}
      >
        {Object.entries(options).map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
}

export const Case = ({ nom, libelle, cochee }: { nom: string; libelle: string; cochee?: boolean | null }) => (
  <label className="ligne">
    <input type="checkbox" name={nom} defaultChecked={cochee ?? false} />
    {libelle}
  </label>
);

/** `part` : de 0 à 1, ou `null` quand la fin n'est pas connue. */
export const Progression = ({ libelle, part }: { libelle: string; part: number | null }) => (
  <label className="champ">
    {libelle}
    <progress value={part ?? undefined} />
  </label>
);

type PropsFormulaire = Enfants & {
  envoyer: (f: FormData) => Promise<unknown>;
  action: string;
  annuler?: () => void;
  confirmer?: boolean;
};
/** `confirmer` : pour un formulaire qui reste ouvert, dit que l'enregistrement est fait. */
export function Formulaire({ envoyer, action, annuler, confirmer, children }: PropsFormulaire) {
  const [fait, setFait] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const soumettre = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErreur(null);
    setFait(false);
    try {
      await envoyer(new FormData(e.currentTarget));
      setFait(true);
    } catch (x) {
      console.error(x);
      setErreur(texteErreur(codeErreur(x)));
    }
  };
  return (
    <form className="pile" onSubmit={soumettre} onChange={() => setFait(false)}>
      {children}
      {erreur && <Message>{erreur}</Message>}
      {confirmer && fait && <p role="status">Enregistré.</p>}
      <Ligne>
        <Bouton envoi principal>
          {action}
        </Bouton>
        {annuler && <Bouton onClick={annuler}>Annuler</Bouton>}
      </Ligne>
    </form>
  );
}

export const Donnees = ({ valeurs }: { valeurs: [string, string][] }) => (
  <dl className="donnees">
    {valeurs.map(([nom, v]) => (
      <div key={nom}>
        <dt>{nom}</dt>
        <dd>{v}</dd>
      </div>
    ))}
  </dl>
);

export function Liste<T extends { id: string }>({
  elements,
  rendu,
}: {
  elements: readonly T[];
  rendu: (e: T) => ReactNode;
}) {
  return (
    <ul className="liste">
      {elements.map((e) => (
        <li key={e.id}>{rendu(e)}</li>
      ))}
    </ul>
  );
}

type PropsRecherche = { libelle: string; valeur: string; changer: (v: string) => void };
/** Réagit à chaque lettre. Le curseur y est placé dès l'ouverture. */
export function Recherche({ libelle, valeur, changer }: PropsRecherche) {
  const id = useId();
  const champ = useRef<HTMLInputElement>(null);
  useEffect(() => champ.current?.focus(), []);
  return (
    <label className="champ" htmlFor={id}>
      {libelle}
      <input
        ref={champ}
        id={id}
        name="recherche"
        type="search"
        autoComplete="off"
        value={valeur}
        onChange={(e) => changer(e.target.value)}
      />
    </label>
  );
}

type PropsOnglets<N extends string> = { noms: readonly N[]; actuel: N; choisir: (nom: N) => void };
export const Onglets = <N extends string>({ noms, actuel, choisir }: PropsOnglets<N>) => (
  <nav className="ligne onglets">
    {noms.map((n) => (
      <button type="button" key={n} aria-current={n === actuel ? "page" : undefined} onClick={() => choisir(n)}>
        {n}
      </button>
    ))}
  </nav>
);

export const Lien = ({ onClick, children }: Enfants & { onClick: () => void }) => (
  <button type="button" className="lien" onClick={onClick}>
    {children}
  </button>
);

/** Les états d'une lecture : en chargement, en erreur, vide ou prête. */
export function Selon<T>({ de, vide, children }: { de: Requete<T>; vide?: ReactNode; children: (d: T) => ReactNode }) {
  if (de.etat === "chargement") return <Discret>Chargement</Discret>;
  if (de.etat === "erreur") return <Message>{texteErreur(codeErreur(de.erreur))}</Message>;
  if (vide !== undefined && (de.donnees === null || (Array.isArray(de.donnees) && de.donnees.length === 0)))
    return <>{vide}</>;
  return <>{children(de.donnees)}</>;
}

type Colonne = { cle: string; titre: string; actuelle: boolean; contenu: ReactNode; surDepot: (id: string) => void };
/** Sept colonnes. Une carte `Deplacable` peut être déposée dans une autre colonne. */
export const Semaine = ({ colonnes }: { colonnes: Colonne[] }) => (
  <ol className="semaine">
    {colonnes.map((c) => (
      <li
        key={c.cle}
        aria-current={c.actuelle ? "date" : undefined}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          const id = e.dataTransfer.getData("text/x-seance");
          if (id) c.surDepot(id);
        }}
      >
        <h3>{c.titre}</h3>
        {c.contenu}
      </li>
    ))}
  </ol>
);
export const Deplacable = ({ id, actif, children }: Enfants & { id: string; actif: boolean }) => (
  <article className="carte-seance" draggable={actif} onDragStart={(e) => e.dataTransfer.setData("text/x-seance", id)}>
    {children}
  </article>
);
