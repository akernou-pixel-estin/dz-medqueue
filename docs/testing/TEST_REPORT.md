# Rapport de tests

Seulement des résultats réellement obtenus. Dernière exécution : **28 décembre 2026**, sur Windows 11, en local.

## Résultats

| Contrôle | Commande | Résultat |
|---|---|---|
| Tests du backend, sur un vrai PostgreSQL | `node studio/check.mjs .` | 233 réussis |
| Format et qualité Python (black, ruff) | `node studio/check.mjs .` | aucun défaut |
| Failles connues des paquets Python (pip-audit) | `node studio/check.mjs .` | contrôle réussi |
| Qualité, format et construction du front | `node studio/check.mjs .` | aucun défaut |
| Failles connues des paquets npm | `node studio/check.mjs .` | contrôle réussi (seuil : gravité élevée) |
| Tests dans le navigateur (Edge) | `npm run e2e --prefix frontend` | 332 réussis : 302 écrans et 30 parcours (lancés séparément) |

## Ce que testent les 332 tests du navigateur
Le site construit, la vraie API et une base jetable, recréée à chaque lancement. Rien n'est simulé, sauf la panne de serveur du dernier parcours et le fond de carte, remplacé par une image vide.

- **302 écrans** : les trois espaces, en français, anglais et arabe, de jour, de nuit et en mode simple, du petit téléphone à l'ordinateur. Chacun échoue s'il déborde, s'il a un défaut d'accessibilité détecté par axe ou une erreur dans la console.
- **30 parcours**, dont 13 sur les blocages (`blockages.spec.ts`) : comptes neufs, demande refusée puis refaite ou retirée, deux médecins, séparation en pleine journée, journée close, changement de compte, deux onglets, numéro modifié, médecin sans horaires, ouverture après les heures prévues (sauté vendredi et samedi), jour rouvert vu par le patient. Les 17 autres, dont deux sur la position partagée (acceptée, puis refusée par le navigateur) et un sur les horaires changés sur deux écrans à la fois :
  1. connexion refusée, puis acceptée ;
  2. inscription, recherche, document, ticket, place libérée ;
  3. symptôme touché avec sa force ; signe grave touché ou écrit, orienté vers les secours avant tout ticket ;
  4. échange de place proposé puis accepté ;
  5. document ouvert par le médecin, refusé à la secrétaire ;
  6. profil et réglages : photo, langue, nuit, mot de passe ;
  7. un médecin et une secrétaire créent leur compte et se relient ; elle ouvre, règle et clôture la journée, il ajuste ses durées ;
  8. une urgence avance seulement avec l'accord des patients placés devant ;
  9. une journée à trois : le médecin prévient, la secrétaire agit, les écrans suivent ; QR code vérifié, mauvais code et mauvaise carte refusés, patient retiré ;
  10. serveur en panne : l'écran garde la file et le dit ;
  11. un vendredi demandé, retiré, redemandé, accepté, puis refermé ;
  12. médecin complet, autre médecin proposé, heure prise un autre jour, puis jour fermé : le patient est prévenu ;
  13. une heure réservée au téléphone par la secrétaire ;
  14. plusieurs tickets visibles, alerte pour la même heure, annuler l'un ne touche pas les autres.

## Vérifié à la main
- La vraie carte OpenStreetMap s'affiche avec les cabinets (12 tuiles reçues).
- OSRM (trajet) et Open-Meteo (pluie) répondent à travers l'API.
- Une journée oubliée la veille est signalée, puis clôturée. La clôture est refusée tant qu'un patient est appelé.

## Défauts trouvés par les relectures, puis corrigés
| Défaut | Test ajouté |
|---|---|
| Deux comptes dans le même navigateur se remplaçaient sans le dire : erreurs « pas le droit » | oui, deux onglets |
| Une demande refusée ne pouvait plus jamais être refaite | oui |
| Un patient avec un ticket remplissait tout le formulaire avant d'être refusé | oui |
| Avec deux médecins, une notification ouvrait la fiche dans la mauvaise file | oui |
| Une notification d'une journée close n'ouvrait rien | oui |
| La journée du compte précédent restait en mémoire après une déconnexion | oui |
| Scanner le ticket d'un autre médecin affichait sa file sous le mauvais nom | oui, parcours 7 |
| Le focus du clavier était perdu à la fermeture d'une fenêtre | oui, parcours 2 |
| La limite d'essais de connexion se contournait en changeant de compte | oui, backend |
| La file affichée changeait de médecin quand une autre journée s'ouvrait | non |
| Un clic pendant une action lente était perdu | non |
| Avec deux tickets, l'accueil du patient n'en montrait qu'un : l'autre semblait supprimé | oui, parcours 14 |
| « Rouvrir ce jour » ne rouvrait pas un vendredi : l'accord du médecin était perdu | oui, parcours 11 |
| Le nom lu à voix haute d'un jour différait du texte affiché | oui, écrans |
| Une journée ouverte sans heure de fin proposait des heures jusqu'à 23 h 55 : la fin est maintenant obligatoire | non |
| L'alerte 14 / 115 s'affichait hors de l'écran sur téléphone | oui, parcours 3 |
| Une douleur à la poitrine écrite en arabe n'était pas reconnue | oui, backend |
| « Je pars » était caché sur un petit téléphone | non, vu sur capture |
| La page du médecin plantait quand la journée était clôturée | oui, parcours 7 |
| Le médecin et la secrétaire réglaient la journée en même temps : le second effaçait le changement du premier | oui, parcours 7 |
| Le choix « un peu, moyennement, beaucoup » débordait sur téléphone | oui, écrans |
| Le risque élevé manquait de contraste, la nuit et sur une ligne choisie | oui, écrans |
| Le médecin ne pouvait plus ouvrir les documents d'un patient en attente | oui, parcours 5 |
| Quatre écrans débordaient sur petit téléphone | oui, écrans |
| Un texte effacé s'affichait sous forme de code (« patient.passAt ») | oui, écrans |
| La fiche d'un patient déjà dans la file proposait encore de l'ajouter | non, vu sur capture |
| « Nuages » était coché d'avance quand la météo n'avait pas pu être lue | non |

## Non vérifié
- La liste des communes contre le texte officiel : elle vient d'une source libre, citée dans `docs/ADR.md` (ADR-17).
- La qualité médicale de la gravité estimée : aucun médecin n'a relu les symptômes, les mots ni les points.
- La justesse du risque d'absence : ses poids sont des hypothèses, jamais comparées à de vraies absences.
- La mémoire de l'API sous Linux avec EDS-NLP (environ 250 Mo mesurés sous Windows).
- « Autour de moi » et la position partagée avec un vrai GPS : les tests donnent une position au navigateur.
- Les textes anglais et arabes par une personne dont c'est la langue.
- La lecture du QR code avec une vraie caméra. La saisie du code à la main est testée.
- Un lecteur d'écran réel. axe ne détecte qu'une partie des défauts d'accessibilité.
- Les autres navigateurs qu'Edge, et de vrais téléphones.
- L'image Docker : Docker n'était pas démarré sur la machine.
- La CI sur GitHub et la mise en ligne : le dépôt et les comptes n'existent pas encore.
- La charge avec beaucoup d'utilisateurs en même temps.
