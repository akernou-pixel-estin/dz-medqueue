# DZ-MedQueue

La file d'attente du médecin, suivie de chez soi. Le patient prend un ticket en ligne, voit son heure de passage changer en direct et sait quand partir. Le cabinet gère la file sur un seul écran.

Projet de génie logiciel, ESTIN Béjaïa, 1CS5, 2025/2026.

[![CI](https://github.com/akernou-pixel-estin/dz-medqueue/actions/workflows/ci.yml/badge.svg)](https://github.com/akernou-pixel-estin/dz-medqueue/actions/workflows/ci.yml)

| | |
|---|---|
| Site en ligne | https://dz-medqueue-estin-gilt.vercel.app |
| API et documentation | https://dz-medqueue-api.onrender.com/docs |
| Kanban | *à compléter* |

## Équipe
| Membre | Rôle dans le projet |
|---|---|
| *à compléter* | |
| *à compléter* | |
| *à compléter* | |

## Ce que fait l'application
- **Recherche** : 56 spécialités, 69 wilayas, 1 541 communes, carte, « autour de moi », appel direct, itinéraire.
- **Patient** : ticket en ligne, symptômes à toucher, place en direct, heure de passage et de départ conseillée, QR code, documents pour le médecin, messages, historique. Français, anglais et arabe, mode nuit et mode simple.
- **Secrétaire** (ordinateur) : elle tient la file. Ouverture de la journée selon la météo et six autres critères, file en direct, arrivées, QR code, urgences, absences, retards, fiches des patients, bilan.
- **Médecin** : consultation en cours, « j'ai fini » et « je suis prêt » envoyés à sa secrétaire, suivi du jour, ses patients, son activité, son cabinet et ses secrétaires.
- **Urgence** : elle avance seulement si les patients placés devant acceptent, sauf danger immédiat.
- **Risque d'absence** : probabilité calculée (chaleur, âge, voiture, distance, grève, historique), raisons affichées, visible par le cabinet seulement. Il ne change jamais l'ordre de la file.
- **Gravité estimée** : points des symptômes choisis, et lecture du texte libre sur notre serveur avec [EDS-NLP](https://github.com/aphp/edsnlp) (AP-HP, BSD-3-Clause). Ce n'est pas un diagnostic.
- **Échange de place** : proposé entre deux voisins, seulement avec l'accord du patient de devant.

## Technique
| Partie | Choix |
|---|---|
| Backend | Python, FastAPI, SQLAlchemy, Alembic |
| Base | PostgreSQL |
| Frontend | React, Vite, Tailwind CSS, Zustand, Leaflet |
| Tests | pytest, Playwright, axe |
| En ligne | Render, Neon, Vercel (offres gratuites) |

## Lancer sur son ordinateur
Il faut Python 3.13 ou plus et Node 24. Commandes PowerShell, depuis la racine.

**1. Base de données**, sans Docker (Windows) :

```powershell
npm ci --prefix studio
node studio/pg.mjs start
```

Avec Docker, voir la fin de [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

**2. Backend** :

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip install -r requirements-dev.txt
copy .env.example .env
```

Avec Python 3.14, l'outil de lecture médicale demande deux commandes de plus. Sans elles, l'application marche avec son lexique seul :

```powershell
.\.venv\Scripts\pip install -r requirements-py314.txt
.\.venv\Scripts\pip install --no-deps edsnlp==0.24.0
```

Remplir `JWT_SECRET` et `SEED_PASSWORD` dans `backend/.env`, puis :

```powershell
.\.venv\Scripts\alembic upgrade head
.\.venv\Scripts\python seed.py
.\.venv\Scripts\python -m uvicorn app.main:app --port 8010
```

**3. Frontend**, dans un second terminal :

```powershell
cd frontend
npm ci
npm run dev
```

Patients : http://localhost:5190. Cabinet : http://localhost:5190/cabinet. La documentation de l'API est sur http://127.0.0.1:8010/docs.

## Comptes de démonstration
Mot de passe : la valeur de `SEED_PASSWORD` dans `backend/.env`.

| Rôle | Email |
|---|---|
| Patiente à qui un échange est proposé (15 min après un `--reset`) | `patient@demo.dz` |
| Patient qui pourrait avancer | `yacine@demo.dz` |
| Secrétaire, Cabinet Soummam | `secretaire@demo.dz` |
| Médecin généraliste | `medecin@demo.dz` |
| Cardiologue | `cardio@demo.dz` |
| Autre cabinet, à Akbou | `medecin.akbou@demo.dz`, `secretaire.akbou@demo.dz` |
| Médecin sans journée ouverte et sans secrétaire | `orthopediste@demo.dz` |

`python seed.py --reset` remet la file de démonstration à l'heure actuelle.

## Tests
```powershell
node studio/check.mjs .
```

Lance black, ruff, pytest, l'audit des paquets, ESLint, Prettier et le build. Les parcours dans un vrai navigateur, base allumée :

```powershell
npm run e2e --prefix frontend
```

## Documents
- [Cahier des charges](docs/PROJECT_SPEC.md) et [décisions techniques](docs/ADR.md)
- Schémas UML : [cas d'utilisation](docs/uml/01-cas-utilisation.md), [classes](docs/uml/02-classes.md), [séquence](docs/uml/03-sequence.md), [états](docs/uml/04-etats.md), [activité](docs/uml/05-activite.md), [déploiement](docs/uml/06-deploiement.md)
- [Architecture](docs/architecture/SYSTEM_ARCHITECTURE.md), [base de données](docs/database/DATABASE_SCHEMA.md), [contrat d'API](docs/api/API_CONTRACT.yaml), [design](docs/design/DESIGN.md)
- [Mise en ligne](docs/DEPLOYMENT.md), [rapport de tests](docs/testing/TEST_REPORT.md)
- [Travailler à trois sur GitHub](docs/GUIDE_EQUIPE.md)
- Bilans : [sprint 1](docs/SPRINT_1.md), [sprint 2](docs/SPRINT_2.md)
