-- Bibliothèque de traces : fichiers GPX importés et parcours dessinés dans l'app.
-- La trace elle-même est toujours un fichier GPX rangé avec les originaux. Modifier un parcours en range un nouveau.
CREATE TABLE traces (
  id TEXT PRIMARY KEY,
  profil_id TEXT NOT NULL REFERENCES profils(id),
  cree_le TEXT NOT NULL,
  modifie_le TEXT NOT NULL,
  appareil_id TEXT NOT NULL REFERENCES appareils(id),
  supprime_le TEXT,
  nom TEXT NOT NULL,
  origine TEXT NOT NULL CHECK (origine IN ('import', 'dessin')),
  original TEXT NOT NULL REFERENCES originaux(empreinte),
  -- Fichier reçu, pour le reconnaître même quand ses altitudes ont été recalculées. NULL : parcours dessiné.
  recu TEXT REFERENCES originaux(empreinte),
  -- Valeurs calculées depuis le fichier. NULL : le fichier n'a pas d'altitude.
  distance_m REAL NOT NULL,
  montee_m REAL,
  descente_m REAL,
  -- D'où viennent les altitudes : le fichier reçu, ou l'altimétrie de l'IGN.
  altitudes TEXT CHECK (altitudes IN ('fichier', 'ign')),
  -- Points posés par la personne, pour reprendre le dessin : [{ lat, lon, droit }].
  etapes TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(etapes)),
  -- Difficulté maximale des sentiers demandée au dessin, de 1 à 6 sur l'échelle suisse.
  difficulte INTEGER CHECK (difficulte BETWEEN 1 AND 6)
) STRICT;
CREATE UNIQUE INDEX traces_original ON traces(profil_id, original) WHERE supprime_le IS NULL;
