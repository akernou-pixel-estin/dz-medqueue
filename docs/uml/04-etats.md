# 4. États d'un ticket

Source unique : `backend/app/domain/state_machine.py`. Toute autre transition renvoie l'erreur 409 `ILLEGAL_TRANSITION`.

```mermaid
stateDiagram-v2
  [*] --> EN_ATTENTE : ticket pris
  EN_ATTENTE --> APPELE : appeler le suivant
  EN_ATTENTE --> ABSENT : annulation du patient, absence signalée ou clôture
  APPELE --> EN_CONSULTATION : commencer
  APPELE --> ABSENT : ne se présente pas
  EN_CONSULTATION --> TERMINE : terminer
  TERMINE --> [*]
  ABSENT --> [*]
  note right of ABSENT
    État définitif. Si la personne revient,
    elle reçoit un nouveau ticket en fin de file.
  end note
  note right of APPELE
    Seulement un ticket vérifié à l'accueil.
  end note
```
