# 6. Déploiement

```mermaid
flowchart LR
  subgraph Appareil[Téléphone ou ordinateur]
    N[Navigateur]
  end
  subgraph Vercel
    V[Fichiers statiques : React construit par Vite]
  end
  subgraph Render[Render, conteneur Python 3.13]
    A[Uvicorn + FastAPI]
  end
  subgraph Neon
    D[(PostgreSQL)]
  end
  subgraph GitHub
    G[Dépôt] --> CI[Actions : lint, tests, build]
  end
  N -- HTTPS --> V
  N -- HTTPS, JSON, JWT --> A
  A -- TLS, SQL --> D
  A -- HTTPS --> O[OSRM : trajets]
  A -- HTTPS --> W[Open-Meteo : pluie]
  CI -. déploie si tout est vert .-> A
  G -. déploie .-> V
```

État au 22/12/2026 : fichiers de configuration prêts, mise en ligne **pas encore faite**. Voir `docs/DEPLOYMENT.md`.
