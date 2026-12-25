-- Fiche complète d'une course et dépenses de l'IA.

ALTER TABLE courses ADD COLUMN site TEXT;
-- Points de passage : [{ nom, km, ravitaillement, barriere }]. `barriere` garde les mots publiés.
ALTER TABLE courses ADD COLUMN passages TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(passages));
ALTER TABLE courses ADD COLUMN materiel TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(materiel));
ALTER TABLE courses ADD COLUMN inscription_debut TEXT;
ALTER TABLE courses ADD COLUMN inscription_fin TEXT;
-- Tel que publié, avec sa monnaie.
ALTER TABLE courses ADD COLUMN prix TEXT;
ALTER TABLE courses ADD COLUMN trace TEXT REFERENCES originaux(empreinte);
ALTER TABLE courses ADD COLUMN rappels_faits TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(rappels_faits));
-- Dernier essai de relecture du site, réussi ou non.
ALTER TABLE courses ADD COLUMN relue_le TEXT;
ALTER TABLE courses ADD COLUMN relecture_reussie INTEGER CHECK (relecture_reussie IN (0, 1));
-- Changements trouvés sur le site, en attente de la décision de la personne.
ALTER TABLE courses ADD COLUMN changements TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(changements));

-- Chaque appel à l'IA et son coût estimé, propre à ce Mac. Jamais le contenu envoyé ni reçu.
CREATE TABLE ia_appels (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  le TEXT NOT NULL,
  tache TEXT NOT NULL,
  modele TEXT NOT NULL,
  jetons_entree INTEGER NOT NULL,
  jetons_sortie INTEGER NOT NULL,
  recherches INTEGER NOT NULL,
  cout_usd REAL NOT NULL CHECK (cout_usd >= 0)
) STRICT;
CREATE INDEX ia_appels_le ON ia_appels(le);
