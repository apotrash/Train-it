-- Socle de Train-it.
-- Unités fixes : mètres, secondes, kilogrammes. Le nom de la colonne porte l'unité.
-- Instants en temps universel (AAAA-MM-JJTHH:MM:SS.mmmZ) avec leur fuseau à côté.
-- `jour` est la date locale vécue par la personne (AAAA-MM-JJ).
-- Les colonnes id, profil_id, cree_le, modifie_le, appareil_id et supprime_le sont remplies par Rust.

CREATE TABLE appareils (
  id TEXT PRIMARY KEY,
  nom TEXT NOT NULL,
  cree_le TEXT NOT NULL
) STRICT;

CREATE TABLE profils (
  id TEXT PRIMARY KEY,
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  prenom TEXT,
  fuseau TEXT
) STRICT;

-- Réglages propres à ce Mac et à ce fichier : appareil courant, profil actif, sauvegarde.
CREATE TABLE reglages_locaux (
  cle TEXT PRIMARY KEY,
  valeur TEXT NOT NULL
) STRICT;

-- Réglages d'entraînement, suivis et transmissibles à un autre appareil.
CREATE TABLE reglages (
  id TEXT PRIMARY KEY,
  profil_id TEXT NOT NULL REFERENCES profils(id),
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  cle TEXT NOT NULL,
  valeur TEXT NOT NULL CHECK (json_valid(valeur))
) STRICT;
CREATE UNIQUE INDEX reglages_cle ON reglages(profil_id, cle) WHERE supprime_le IS NULL;

-- Fichiers reçus, gardés tels quels sur le disque. L'empreinte SHA-256 sert de nom.
CREATE TABLE originaux (
  empreinte TEXT PRIMARY KEY,
  nom TEXT NOT NULL,
  octets INTEGER NOT NULL,
  recu_le TEXT NOT NULL
) STRICT;

CREATE TABLE courses (
  id TEXT PRIMARY KEY,
  profil_id TEXT NOT NULL REFERENCES profils(id),
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  nom TEXT NOT NULL,
  jour TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('principale', 'etape')),
  lieu TEXT,
  heure_depart TEXT,
  fuseau TEXT,
  distance_m REAL,
  denivele_m REAL,
  temps_max_s REAL,
  objectif TEXT,
  -- Pour chaque information importée : page d'origine et date de lecture.
  sources TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(sources))
) STRICT;
CREATE UNIQUE INDEX courses_principale ON courses(profil_id) WHERE role = 'principale' AND supprime_le IS NULL;

CREATE TABLE seances (
  id TEXT PRIMARY KEY,
  profil_id TEXT NOT NULL REFERENCES profils(id),
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  jour TEXT NOT NULL,
  debut_utc TEXT,
  type TEXT NOT NULL CHECK (type IN ('endurance', 'longue', 'cotes', 'seuil', 'marche', 'descente', 'renforcement')),
  titre TEXT NOT NULL,
  duree_s REAL NOT NULL CHECK (duree_s > 0),
  distance_m REAL,
  denivele_m REAL,
  blocs TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(blocs)),
  etat TEXT NOT NULL DEFAULT 'prevue' CHECK (etat IN ('prevue', 'faite', 'manquee', 'annulee')),
  origine TEXT NOT NULL DEFAULT 'saisie' CHECK (origine IN ('saisie', 'calcul'))
) STRICT;
CREATE INDEX seances_jour ON seances(profil_id, jour) WHERE supprime_le IS NULL;

CREATE TABLE sorties (
  id TEXT PRIMARY KEY,
  profil_id TEXT NOT NULL REFERENCES profils(id),
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  -- Identité stable de la sortie : une même sortie reçue deux fois garde la même clé.
  cle TEXT NOT NULL,
  coros_id TEXT,
  original TEXT REFERENCES originaux(empreinte),
  seance_id TEXT REFERENCES seances(id),
  sport TEXT NOT NULL CHECK (sport IN ('course', 'trail', 'randonnee', 'velo', 'renforcement', 'autre')),
  titre TEXT,
  jour TEXT NOT NULL,
  debut_utc TEXT NOT NULL,
  fuseau TEXT NOT NULL,
  montre TEXT,
  -- Totaux donnés par la montre. Les valeurs calculées par Train-it sont dans `indicateurs`.
  distance_m REAL,
  duree_s REAL NOT NULL,
  duree_totale_s REAL,
  denivele_m REAL,
  fc_moyenne REAL,
  fc_max REAL,
  ignoree INTEGER NOT NULL DEFAULT 0 CHECK (ignoree IN (0, 1))
) STRICT;
CREATE UNIQUE INDEX sorties_cle ON sorties(profil_id, cle);
CREATE UNIQUE INDEX sorties_coros ON sorties(profil_id, coros_id) WHERE coros_id IS NOT NULL;
CREATE INDEX sorties_debut ON sorties(profil_id, debut_utc) WHERE supprime_le IS NULL;

-- Mesures seconde par seconde, recalculables depuis le fichier d'origine.
CREATE TABLE courbes (
  sortie_id TEXT PRIMARY KEY REFERENCES sorties(id),
  donnees BLOB NOT NULL
) STRICT;

-- Valeurs calculées, jamais saisies. Une nouvelle formule porte un nouveau numéro de version.
CREATE TABLE indicateurs (
  sortie_id TEXT NOT NULL REFERENCES sorties(id),
  nom TEXT NOT NULL,
  version INTEGER NOT NULL,
  valeur TEXT NOT NULL CHECK (json_valid(valeur)),
  calcule_le TEXT NOT NULL,
  PRIMARY KEY (sortie_id, nom)
) STRICT, WITHOUT ROWID;

CREATE TABLE sante_jours (
  id TEXT PRIMARY KEY,
  profil_id TEXT NOT NULL REFERENCES profils(id),
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  jour TEXT NOT NULL,
  -- NULL signifie « pas de mesure ». Zéro n'est jamais une valeur de remplacement.
  sommeil_s REAL CHECK (sommeil_s > 0),
  vfc_ms REAL CHECK (vfc_ms > 0),
  fc_repos REAL CHECK (fc_repos > 0),
  stress REAL,
  recuperation REAL,
  mesure_par TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX sante_jour ON sante_jours(profil_id, jour) WHERE supprime_le IS NULL;

CREATE TABLE pesees (
  id TEXT PRIMARY KEY,
  profil_id TEXT NOT NULL REFERENCES profils(id),
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  cle TEXT,
  jour TEXT NOT NULL,
  instant_utc TEXT NOT NULL,
  fuseau TEXT NOT NULL,
  poids_kg REAL NOT NULL CHECK (poids_kg > 0),
  masse_grasse_kg REAL,
  masse_musculaire_kg REAL,
  mesure_par TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX pesees_cle ON pesees(profil_id, cle) WHERE cle IS NOT NULL;

-- Ressenti du matin (sortie_id vide) ou d'après-sortie.
CREATE TABLE ressentis (
  id TEXT PRIMARY KEY,
  profil_id TEXT NOT NULL REFERENCES profils(id),
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  jour TEXT NOT NULL,
  moment TEXT NOT NULL CHECK (moment IN ('matin', 'apres')),
  sortie_id TEXT REFERENCES sorties(id),
  effort INTEGER CHECK (effort BETWEEN 1 AND 10),
  fatigue INTEGER CHECK (fatigue BETWEEN 0 AND 10),
  jambes INTEGER CHECK (jambes BETWEEN 0 AND 10),
  moral INTEGER CHECK (moral BETWEEN 0 AND 10),
  digestion INTEGER CHECK (digestion BETWEEN 0 AND 10),
  douleur INTEGER CHECK (douleur BETWEEN 0 AND 10),
  douleur_zone TEXT,
  foulee_modifiee INTEGER CHECK (foulee_modifiee IN (0, 1)),
  malade INTEGER CHECK (malade IN (0, 1)),
  signe_alarme INTEGER CHECK (signe_alarme IN (0, 1)),
  remarque TEXT,
  CHECK ((moment = 'apres') = (sortie_id IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX ressentis_matin ON ressentis(profil_id, jour) WHERE moment = 'matin' AND supprime_le IS NULL;
CREATE UNIQUE INDEX ressentis_sortie ON ressentis(sortie_id) WHERE sortie_id IS NOT NULL AND supprime_le IS NULL;

-- Agenda : heures occupées seulement, jamais le titre ni les participants.
CREATE TABLE creneaux_occupes (
  id TEXT PRIMARY KEY,
  profil_id TEXT NOT NULL REFERENCES profils(id),
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  cle TEXT NOT NULL,
  debut_utc TEXT NOT NULL,
  fin_utc TEXT NOT NULL,
  CHECK (fin_utc > debut_utc)
) STRICT;
CREATE UNIQUE INDEX creneaux_cle ON creneaux_occupes(profil_id, cle);

-- Journal des décisions : quelle règle, sur quelles données, avec quel effet.
CREATE TABLE ajustements (
  id TEXT PRIMARY KEY,
  profil_id TEXT NOT NULL REFERENCES profils(id),
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  seance_id TEXT NOT NULL REFERENCES seances(id),
  regle TEXT NOT NULL,
  regle_version INTEGER NOT NULL,
  raison TEXT NOT NULL,
  donnees TEXT NOT NULL CHECK (json_valid(donnees)),
  avant TEXT NOT NULL CHECK (json_valid(avant)),
  apres TEXT NOT NULL CHECK (json_valid(apres)),
  decision TEXT NOT NULL CHECK (decision IN ('appliquee', 'proposee', 'acceptee', 'refusee', 'defaite'))
) STRICT;
CREATE INDEX ajustements_seance ON ajustements(seance_id);

-- État de chaque service, propre à ce Mac.
CREATE TABLE connexions (
  service TEXT PRIMARY KEY,
  etat TEXT NOT NULL CHECK (etat IN ('active', 'autorisation_expiree', 'en_erreur')),
  derniere_reussite TEXT,
  derniere_tentative TEXT,
  prochaine TEXT,
  echecs INTEGER NOT NULL DEFAULT 0,
  message TEXT
) STRICT;

-- Chaque modification, avec sa date et son appareil. Servira à la synchronisation avec l'iPhone.
CREATE TABLE historique (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  le TEXT NOT NULL,
  appareil_id TEXT NOT NULL,
  origine TEXT NOT NULL,
  nom_table TEXT NOT NULL,
  ligne_id TEXT NOT NULL,
  avant TEXT,
  apres TEXT NOT NULL
) STRICT;
CREATE INDEX historique_ligne ON historique(nom_table, ligne_id);
