# Architecture du système

```mermaid
flowchart LR
  N[Navigateur<br/>React + Vite<br/>Vercel] -- HTTPS / REST --> A[API FastAPI<br/>Render]
  A -- TLS --> P[(PostgreSQL<br/>Neon)]
  A -- HTTPS --> M[Open-Meteo]
  A -- HTTPS --> O[OSRM]
  N -- HTTPS --> C[OpenStreetMap<br/>fond de carte]
```

## Couches du backend
| Couche | Rôle | Interdit |
|---|---|---|
| Routes | Valider, appeler un service, répondre | Règle métier, requête SQL |
| Services | Transactions, verrou, orchestration | Détail HTTP |
| Repositories | Requêtes SQL de lecture | Règle métier |
| Règles | Fonctions pures : états, heures, risque, gravité, échange, conditions du jour | Base, réseau, horloge cachée |
| Modèles | Tables et contraintes | Logique d'écran |

## Trois espaces dans le même site
| Espace | Adresse | Code |
|---|---|---|
| Patient | `/` | `frontend/src/patient` |
| Secrétaire | `/cabinet`, puis son compte | `frontend/src/secretary` |
| Médecin | `/cabinet`, puis son compte | `frontend/src/doctor` |

Chaque espace est chargé séparément : un patient ne télécharge pas le code du cabinet. Les parties communes au cabinet sont dans `frontend/src/staff`.

## Choix transverses
- Temps réel : le front relit la file toutes les 4 à 5 secondes, et s'arrête quand l'onglet est caché.
- Le navigateur charge seulement le fond de carte. Les autres API externes sont appelées par le back : délai court, cache en base, valeur de repli.
- Le QR code contient un code aléatoire, jamais de donnée personnelle.
