# Sauvegarde

Chaque jour, une copie chiffrée de la base et des fichiers de la montre va dans iCloud Drive, dossier `Train-it`. La base active n'y va jamais : iCloud pourrait l'abîmer.

- Copies gardées : les 7 dernières, une par semaine sur 5 semaines, une par mois sur un an.
- Tous les 30 jours, la dernière copie est vraiment déchiffrée et ouverte.
- Restaurer met l'ancienne base de côté dans le dossier de l'app.

## Relire une sauvegarde sans Train-it

Les fichiers suivent le format ouvert [age](https://age-encryption.org), puis zstd. La clé se retrouve depuis la phrase :

1. phrase BIP-39 française de 12 mots, convertie en 16 octets ;
2. HKDF-SHA256, sans sel, avec l'information `train-it sauvegarde v1`, sur 32 octets ;
3. encodage Bech32 avec le préfixe `AGE-SECRET-KEY-`.

```sh
age -d -i cle.txt train-it-AAAA-MM-JJ.db.zst.age | zstd -d > train-it.db
```

Changer l'une de ces étapes rendrait les sauvegardes existantes illisibles. Un test le garde.
