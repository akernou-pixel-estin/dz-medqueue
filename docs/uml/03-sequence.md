# 3. Séquences

## Appeler le suivant

C'est l'action la plus sensible : deux postes peuvent cliquer en même temps.

```mermaid
sequenceDiagram
  actor M as Secrétaire
  participant F as Frontend React
  participant R as Route staff.call_next
  participant S as services.queue
  participant E as queue_engine
  participant B as PostgreSQL
  actor P as Patient

  M->>F: Appeler le ticket 6
  F->>R: POST /staff/days/1/call-next (JWT)
  R->>R: rôle secrétaire, sinon 403
  R->>S: call_next(db, day_id, staff, now)
  S->>B: SELECT consultation_days ... FOR UPDATE
  Note over S,B: Un second appel attend ici la fin du premier
  S->>B: SELECT tickets de la journée
  alt Un patient est déjà appelé ou en consultation
    S-->>F: 409 CONSULTATION_IN_PROGRESS
  else Aucun patient présent avec un ticket vérifié
    S-->>F: 409 NO_PATIENT_READY
  else Un patient présent a son ticket vérifié
    S->>E: next_to_call(items)
    E-->>S: premier patient présent et vérifié
    S->>S: check_transition(EN_ATTENTE, APPELE)
    S->>B: UPDATE ticket, INSERT événement et notifications
    S->>E: compute_schedule(items)
    E-->>S: nouvelles heures
    S->>B: COMMIT, le verrou est libéré
    S-->>F: 200, file recalculée
  end
  loop toutes les 5 secondes
    P->>R: GET /tickets/{id}
    R-->>P: état APPELE, « C'est à vous »
  end
```

## Le médecin prévient, la secrétaire agit

```mermaid
sequenceDiagram
  actor D as Médecin
  participant S as services.queue
  participant B as PostgreSQL
  actor K as Secrétaire
  actor P as Patients

  D->>S: POST /staff/days/{id}/signal (FINI)
  S->>S: un patient est bien en consultation ? sinon 409
  S->>B: enregistre le signal, notifie la secrétaire
  S-->>K: « a fini avec ce patient »
  K->>S: terminer la consultation
  S->>B: EN_CONSULTATION vers TERMINE, efface le signal
  Note over D,P: chaque écran relit la file toutes les 4 à 5 secondes
  S-->>D: l'écran passe au suivant tout seul
  S-->>P: une place de moins devant
```

## Proposer un échange de place

```mermaid
sequenceDiagram
  actor D as Patient de devant
  actor A as Patient juste après
  participant S as services.queue
  participant G as severity
  participant X as exchange
  participant B as PostgreSQL

  A->>S: prend un ticket avec une description
  S->>B: verrou sur la journée
  S->>G: assess_severity(symptômes, force, texte, âge)
  G-->>S: niveau, points, raisons
  S->>X: best_exchanges(patients voisins)
  X-->>S: paire utile
  S->>B: INSERT échange, valable 15 minutes
  S-->>D: Pouvez-vous laisser passer un patient ?
  S-->>A: Peut-être plus tôt, à confirmer
  alt D accepte à temps
    D->>S: POST /exchanges/{id}/answer (oui)
    S->>B: permute les deux rangs
    S-->>A: Confirmé, nouvelle heure
  else D refuse ou ne répond pas
    S-->>A: Pas de changement
  end
```

## Traiter une urgence avec l'accord des patients

```mermaid
sequenceDiagram
  actor U as Patient urgent
  actor S as Secrétaire
  participant Q as services.queue
  participant B as PostgreSQL
  actor D as Patients devant

  U->>Q: prend un ticket « urgence »
  Q-->>S: notification « urgence à traiter »
  alt Danger immédiat
    S->>Q: IMMEDIATE
    Q->>B: la personne passe en premier
  else Demander l'accord
    S->>Q: ACCORD
    Q->>B: une question par patient devant, valable 5 minutes
    Q-->>D: Laissez-vous passer une urgence ?
    loop chaque réponse
      D->>Q: oui ou non (ou la secrétaire la note)
      Note over Q,B: tant que le voisin de devant a dit oui, l'urgence avance d'une place
      Q->>B: permute les deux rangs, recalcule les heures
      Q-->>S: réponse et nouvelle file
    end
  else Pas une urgence
    S->>Q: REFUS
    Q-->>U: vous gardez votre place
  end
```

## Deux patients choisissent la même heure

```mermaid
sequenceDiagram
  actor A as Samia
  actor K as Karim
  participant S as services.queue
  participant B as PostgreSQL

  A->>S: POST /tickets (9 h 20)
  K->>S: POST /tickets (9 h 20)
  S->>B: verrou sur le médecin, pour Samia
  Note over K,B: La demande de Karim attend la fin de la première
  S->>B: 9 h 20 libre ? oui, INSERT ticket, COMMIT
  S-->>A: 201, ticket confirmé
  S->>B: verrou sur le médecin, pour Karim, puis relecture
  S-->>K: 409 SLOT_TAKEN
  Note over K: L'écran relit les heures et le dit
```
