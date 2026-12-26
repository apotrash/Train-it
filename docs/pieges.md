# Pièges connus

| Piège                                                                                                              | Solution                                                                                |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `requestAnimationFrame` ne se déclenche pas dans une fenêtre cachée                                                | La fenêtre s'ouvre cachée : prévenir avec `setTimeout` (`Aujourdhui.tsx`)               |
| Effacer `train-it.db` sans `-wal` ni `-shm` fait revenir d'anciennes pages                                         | Déplacer les trois fichiers ensemble (`Base::remplacer`)                                |
| MapLibre lève une erreur sans WebGL et React retire alors tout l'écran                                             | L'ouverture de la carte est protégée (`Trace.tsx`)                                      |
| uPlot s'arrête au chargement si la langue du système est invalide (« C »)                                          | Langue fixée au français dans `main.tsx` ; `parcours` tourne avec cette langue          |
| Une erreur d'affichage non retenue vide toute la fenêtre                                                           | Entourer les parties fragiles avec `Garde`                                              |
| MapLibre ne comprend pas `light-dark()`                                                                            | Lire la couleur calculée par le navigateur (`carte.ts`)                                 |
| Relief 3D saccadé sur Plan IGN (test du 25 décembre 2026)                                                          | Définition réduite et ombrage coupé en 3D ; à mesurer sur Mac                           |
| Mémoire entre 0,6 et 2 Go sans cause connue (même test)                                                            | Une seule carte à la fois, cache borné, relevé toutes les 10 minutes dans `memoire.csv` |
| 120 images par seconde demandent un réglage privé de WebKit                                                        | Non utilisé : l'app vise 60 images par seconde                                          |
| Sans certificat, macOS peut redemander l'accès au trousseau après une mise à jour                                  | À vérifier sur Mac ; un certificat local gratuit réglerait la question                  |
| Le module de notification de Tauri 2 n'affiche plus rien sur les macOS récents, sans erreur                        | `avis_mac.rs` appelle `UNUserNotificationCenter`                                        |
| `UNUserNotificationCenter` arrête le programme hors d'une app installée                                            | Vérifier l'identifiant de l'app avant l'appel                                           |
| Aucun pilote de test pour WKWebView                                                                                | Parcours complet sous Linux, ouverture vérifiée sur Mac                                 |
| Une commande Rust qui attend le réseau avec `block_on` arrête l'app                                                | Écrire une commande `async`, comme `course_lire`                                        |
| L'API ne lit pas les pages affichées par JavaScript ni celles que `robots.txt` refuse                              | Erreur `site_illisible` : proposer le PDF ou le texte collé                             |
| Avec les outils web récents, l'IA filtre les pages avant de les rendre                                             | `allowed_callers: direct`, sinon les extraits ne peuvent plus être contrôlés            |
| Un client `reqwest` bloquant s'arrête s'il est créé dans une commande `async`                                      | Passer par `en_fond` (`commandes.rs`)                                                   |
| Google supprime un client inutilisé pendant six mois                                                               | Une lecture par heure suffit ; sinon en créer un nouveau                                |
| `verifier` et la construction de l'app écrivent la même interface dans `dist`, et échouent s'ils tournent ensemble | Les lancer l'un après l'autre                                                           |
| Le registre d'images de GitHub répond 403 à une demande sans `User-Agent`                                          | Client créé avec `AGENT` (`itineraire.rs`)                                              |
| Recréer les marques de la carte pendant un glissement l'interrompt                                                 | Ne les refaire que si les étapes changent, pas quand un dénivelé arrive (`Traceur.tsx`) |
| Avec BRouter, un réglage mal nommé est ignoré sans erreur                                                          | Vérifier qu'un changement de réglage change le tracé                                    |
