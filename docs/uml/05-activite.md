# 5. Activité : le parcours d'un patient

```mermaid
flowchart TD
  D((Début)) --> A[Chercher un médecin, ou l'appeler]
  A --> B[Choisir le motif]
  B --> B1[Toucher ses symptômes et leur force, ou écrire ; dire si on vient en voiture ; joindre des documents]
  B1 --> C{Urgence ou signe grave ?}
  C -- oui --> C1[Lire les signes graves]
  C1 --> C2{Un signe présent ?}
  C2 -- oui --> C3[Appeler le 14 ou le 115] --> Z((Fin))
  C2 -- non --> E
  C -- non --> E{Une heure libre dans les 7 jours ?}
  E -- non --> E1[Choisir un autre médecin de la même spécialité] --> E
  E -- oui --> E2[Choisir un jour puis une heure, et confirmer le ticket]
  E2 --> F[Attendre chez soi et suivre l'heure]
  F --> G{Que se passe-t-il ?}
  G -- retard, absence ou urgence --> H[Recalcul des heures, message si l'écart atteint 10 min] --> F
  G -- échange proposé, ou urgence derrière moi --> V{J'accepte à temps ?}
  V -- oui --> V1[La personne passe devant moi] --> F
  V -- non --> F
  G -- je ne viens plus --> I[Place libérée, absence excusée] --> Z
  G -- le cabinet ferme ce jour --> X[Prévenu : choisir un autre jour] --> E
  G -- heure de départ --> J[Partir et se présenter à l'accueil]
  J --> K{QR code ou carte vérifiés ?}
  K -- non --> K1[Il n'entre pas : les suivants passent] --> Z
  K -- oui --> L[Appelé]
  L --> M{Présent ?}
  M -- non --> N[Absent] --> O{Revient ?}
  O -- oui --> P[Nouveau ticket en fin de file] --> K
  O -- non --> Z
  M -- oui --> Q[Consultation] --> R[Terminé] --> Z
```
