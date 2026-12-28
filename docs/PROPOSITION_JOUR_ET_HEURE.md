# Proposition : le patient choisit son jour et son heure

État : **codé et testé le 23/12/2026** (ADR-23). La règle est dans `PROJECT_SPEC.md`. Reste à l'annoncer au professeur.

## Le problème
L'ordre suit le numéro du ticket. Une personne d'Akfadou qui prend le ticket 1 à 8 h est première, alors qu'elle ne peut pas être à Béjaïa à temps.

## La règle nouvelle
L'ordre d'une journée suit **l'heure choisie**, plus le numéro. Le jour même, la file reste vivante : retard, absence et urgence recalculent les heures comme aujourd'hui.

## 1. Le programme de la semaine
- Le cabinet règle une semaine type : heures, pause et durées pour chaque jour.
- Dimanche à jeudi : ouverts. Vendredi et samedi : fermés, en gris.
- Le patient voit aujourd'hui et les 7 jours suivants, jamais plus loin.

```mermaid
stateDiagram-v2
  [*] --> Ferme : vendredi ou samedi
  Ferme --> DemandeEnvoyee : la secrétaire demande l'ouverture
  DemandeEnvoyee --> Ouvert : le médecin accepte
  DemandeEnvoyee --> Ferme : le médecin refuse, ou la date passe
  [*] --> Ouvert : dimanche à jeudi
  Ouvert --> Complet : plus aucun créneau
  Complet --> Ouvert : une annulation
```

L'ouverture vaut pour cette date seulement, pas pour tous les vendredis.

## 2. Le patient prend un ticket

```mermaid
flowchart TD
  A[Motif et symptômes] --> B{Signe de danger ?}
  B -- oui --> C[14 ou 115 d'abord]
  B -- non --> D[Choisir un jour]
  D --> E{Des heures libres ?}
  E -- oui --> F[Choisir une heure où il peut être là]
  F --> G[Ticket confirmé]
  E -- "non, ce jour" --> D
  E -- "non, toute la semaine" --> H[Autres médecins de la même spécialité, le plus tôt d'abord]
```

- Une heure est proposée si le trou suffit pour la durée : 10 min pour un contrôle, 20 min pour une consultation.
- Pour aujourd'hui, une heure est proposée seulement après « maintenant + trajet + marge ».
- Un seul ticket en cours par patient et par médecin.

## 3. La gravité
- À la prise du ticket : chaque jour garde **2 créneaux réservés** aux gravités fortes. Le patient concerné les voit comme des heures normales. Un créneau réservé non pris est rendu à tous 2 heures avant.
- Le jour même : l'échange entre voisins reste, avec l'accord du patient de devant.
- Danger immédiat : la secrétaire fait passer la personne en premier, comme aujourd'hui.
- La gravité ne déplace jamais quelqu'un sans son accord. Le risque d'absence ne change jamais l'ordre.

## 4. Un patient déjà au cabinet, ajouté par la secrétaire

```mermaid
flowchart TD
  A[La secrétaire ajoute le patient, déjà présent] --> B{Danger immédiat ?}
  B -- oui --> C[Il passe en premier, les autres sont prévenus]
  B -- non --> D{Un trou assez grand dans la journée ?}
  D -- oui --> E[Placé dans le premier trou]
  D -- non --> F{Reste-t-il du temps avant la fermeture ?}
  F -- oui --> G[Placé après le dernier]
  F -- non --> H[Proposer un autre jour]
```

Il ne retarde jamais un patient qui avait choisi son heure, sauf danger immédiat.

## 5. Les cas difficiles
| Cas | Réponse |
|---|---|
| Le médecin finit en avance | Le suivant passe s'il est présent. Sinon, son heure ne bouge pas : il n'est jamais avancé sans être là. |
| Un patient est en retard | Le premier patient présent passe. Le retardataire garde sa place. |
| Une annulation | L'heure redevient libre pour tous. |
| Le cabinet ferme un jour qui a déjà des tickets | Chaque patient est prévenu et choisit un autre jour. |
| Le programme de la semaine change | Les tickets déjà pris ne bougent pas. |
| Deux patients prennent la même heure en même temps | La base en accepte un seul ; l'autre voit les heures restantes. |

## 6. Ce qui change dans le code
| Partie | Changement |
|---|---|
| Base | Semaine type par médecin ; demande d'ouverture ; heure choisie sur le ticket ; plusieurs journées à venir par médecin (aujourd'hui, une seule journée ouverte est permise) |
| `queue_engine.py` | Tri par heure choisie ; un patient ne commence pas avant son heure, sauf s'il est présent ; recherche du premier trou |
| Patient | Choix du jour, choix de l'heure, page « complet » avec d'autres médecins |
| Secrétaire | Page « Semaine », demande d'ouverture, ajout direct placé tout seul |
| Médecin | Accepter ou refuser une ouverture |
| Tests | Règles du moteur, deux demandes simultanées, les parcours ci-dessus |

## À confirmer
1. Les 2 créneaux réservés aux cas graves, rendus 2 heures avant.
2. L'accord du professeur sur le choix du jour et de l'heure.
