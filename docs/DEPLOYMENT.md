# Mise en ligne de DZ-MedQueue

Base chez **Neon**, API chez **Render**, frontend chez **Vercel**. Offres gratuites.
Aucune de ces étapes n'a encore été exécutée : ce guide est à suivre puis à corriger si un écran a changé.
Les comptes, les mots de passe et les secrets sont saisis par vous, jamais écrits dans le dépôt.

## 0. Avant de commencer

1. `node studio/check.mjs .` doit passer.
2. Le projet est sur GitHub (branche `main`). Vérifiez qu'aucun fichier `.env` n'est publié.
3. L'onglet *Actions* montre le pipeline `CI` en vert.

## 1. Base : Neon

1. Créez un projet, PostgreSQL 17, région Europe (Francfort).
2. Dans *Connect*, désactivez *Connection pooling* (adresse sans `-pooler`) et copiez l'adresse.
3. Gardez `?sslmode=require`. L'adresse `postgresql://...` convient telle quelle.

## 2. API : Render

1. *New > Blueprint*, choisissez le dépôt : Render lit `render.yaml`.
2. Saisissez les trois valeurs demandées :
   - `DATABASE_URL` : l'adresse Neon ;
   - `JWT_SECRET` : sortie de `python -c "import secrets; print(secrets.token_urlsafe(48))"` ;
   - `FRONTEND_ORIGINS` : `http://localhost:5190` pour l'instant (corrigé à l'étape 4).
3. Attendez la fin du déploiement. Les migrations s'exécutent au démarrage.
4. Ouvrez `https://<service>.onrender.com/health`.

Render ne demande les valeurs `sync: false` qu'à la création. Ensuite : onglet *Environment*.
`autoDeployTrigger: checksPass` : Render ne déploie un nouveau commit que si la CI passe.

## 3. Frontend : Vercel

1. *Add New > Project*, choisissez le dépôt.
2. *Root Directory* : `frontend`. Framework : Vite (build `npm run build`, sortie `dist`).
3. Dans *Settings*, choisissez Node 24.
4. Ajoutez `VITE_API_URL` = adresse Render, sans `/` final.
5. Déployez.

`VITE_API_URL` est lue pendant le build : après un changement, redéployez.
Elle est visible dans le navigateur : n'y mettez jamais de secret.

## 4. Relier les deux

Dans Render, mettez `FRONTEND_ORIGINS` = adresse de production Vercel (`https://...vercel.app`), puis redéployez.
Plusieurs adresses : séparées par des virgules. Les adresses d'aperçu Vercel ne sont pas autorisées.

## Variables

| Variable | Où | Obligatoire | Rôle |
|---|---|---|---|
| `DATABASE_URL` | Render, poste local | oui | adresse PostgreSQL |
| `JWT_SECRET` | Render, poste local | oui | 32 caractères au moins ; le changer déconnecte tout le monde |
| `FRONTEND_ORIGINS` | Render | oui en ligne | origines autorisées (CORS) |
| `TRUSTED_PROXY_HOPS` | Render | conseillé (0) | nombre de relais devant l'API ; voir la note plus bas |
| `PYTHON_VERSION` | `render.yaml` | fixé | version de Python |
| `JWT_MINUTES` | Render | non (480) | durée de session |
| `RISK_ENABLED` | Render | non (true) | score de risque d'absence |
| `EXCHANGE_ENABLED` | Render | non (true) | échanges de place proposés |
| `MEDICAL_NLP_ENABLED` | Render | non (true) | lecture médicale EDS-NLP ; `false` si la mémoire manque |
| `EXTERNAL_APIS_ENABLED` | Render | non (true) | trajet et météo |
| `SEED_PASSWORD` | poste local | pour le seed | mot de passe des comptes de démonstration (10 caractères au moins) |
| `VITE_API_URL` | Vercel | oui | adresse de l'API |

`external_timeout_seconds` existe aussi dans `backend/app/config.py` (2,5 s par défaut).

**Mémoire** : l'API complète, avec EDS-NLP chargé, occupe environ 250 Mo sur Windows (mesuré le 23/12/2026). Render gratuit en donne 512.
La valeur sous Linux n'a pas été mesurée. Si le service redémarre par manque de mémoire, mettez `MEDICAL_NLP_ENABLED=false`.
Son chargement prend environ 20 secondes en arrière-plan : l'API répond déjà pendant ce temps.

**`TRUSTED_PROXY_HOPS`** : sans lui, tous les visiteurs en ligne partagent la même adresse, et cinq erreurs de mot de passe
sur un compte le bloquent une minute pour tout le monde. Essayez `1`, puis vérifiez :
six erreurs de mot de passe depuis le Wi-Fi doivent bloquer le Wi-Fi, mais pas la 4G. Si la 4G est bloquée aussi, essayez `2`.
Non vérifié à ce jour.

## Migrations et seed depuis votre poste

Utile pour le seed : l'offre gratuite de Render n'a pas de terminal. PowerShell, depuis `backend/` :

```powershell
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
$env:DATABASE_URL = Read-Host "Adresse Neon"
$env:SEED_PASSWORD = Read-Host "Mot de passe des comptes de demonstration"
.\.venv\Scripts\alembic upgrade head
.\.venv\Scripts\python seed.py
Remove-Item Env:DATABASE_URL, Env:SEED_PASSWORD
```

`JWT_SECRET` doit aussi être défini (`backend/.env` ou variable), sinon le script s'arrête.
Les variables posées dans le terminal passent avant celles de `backend/.env`.

**Attention** : `python seed.py --reset` efface les journées, les tickets et les notifications.
Les comptes de démonstration (`patient@demo.dz`, `medecin@demo.dz`...) partagent le même mot de passe :
choisissez-en un solide, et ne les créez pas dans une base contenant de vraies personnes.

## Vérifier un médecin inscrit seul

Un médecin qui crée son compte est affiché « non vérifié ». Après contrôle de son inscription à l'Ordre,
avec `DATABASE_URL` défini comme ci-dessus, depuis `backend/` :

```powershell
.\.venv\Scripts\python verify_doctor.py
.\.venv\Scripts\python verify_doctor.py adresse@du-medecin
```

La première commande liste les médecins à contrôler, la seconde en marque un.

## Vérifications après la mise en ligne

- [ ] `/health` répond.
- [ ] `/communes` renvoie une liste (la base est lue ; vide tant que le seed n'a pas tourné).
- [ ] Le site Vercel s'ouvre, et une page interne rechargée ne donne pas 404.
- [ ] Connexion patient, médecin, secrétaire ; aucune erreur CORS dans la console.
- [ ] Un ticket pris par le patient apparaît au cabinet.
- [ ] Sur un téléphone, le scan QR de la secrétaire ouvre la caméra.
- [ ] Après 20 minutes d'inactivité, le premier chargement reste compréhensible pour l'utilisateur.

## Retour arrière

- **Render** : *Deploys > Rollback*. Le déploiement automatique est alors coupé : réactivez-le dans
  *Settings* après correction. En gratuit, un ancien build expire au bout de 7 jours ;
  au-delà, annulez le commit (`git revert`) et poussez.
- **Vercel** : *Instant Rollback*, limité en gratuit au déploiement précédent. Ensuite, les nouveaux
  commits ne passent plus en production tant que vous n'avez pas promu un déploiement.
- **Base** : un retour arrière du code ne revient pas sur le schéma. Au démarrage, `alembic upgrade head`
  d'un ancien code peut échouer s'il ne connaît pas la révision en base. Dans ce cas, avec le code
  récent, lancez d'abord `alembic downgrade <révision>` : cela peut détruire des données.
  Créez avant une branche Neon de sauvegarde. La restauration Neon gratuite ne remonte que 6 heures.

## Limites du gratuit (documentation consultée le 22/12/2026)

- **Render** : sommeil après 15 minutes sans trafic, réveil d'environ une minute ; 750 heures par mois ;
  disque effacé à chaque redémarrage ; ni terminal ni pré-déploiement ; ports SMTP bloqués.
  Le compteur d'essais de connexion est en mémoire : il repart à zéro à chaque redémarrage.
- **Neon** : mise en veille après 5 minutes (non réglable) ; 1 Go ; 100 CU-heures par mois et 5 Go de
  trafic sortant par projet ; au-delà du calcul ou du trafic, la base est suspendue.
- **Vercel Hobby** : 100 Go de transfert, 100 déploiements par jour. L'offre Hobby est réservée à un
  usage non commercial (à relire dans les conditions Vercel avant un usage réel en cabinet).

Sources : [Render gratuit](https://render.com/docs/free), [Blueprint](https://render.com/docs/blueprint-spec),
[Retour arrière Render](https://render.com/docs/rollbacks), [Neon](https://neon.com/docs/introduction/plans),
[Vercel Hobby](https://vercel.com/docs/plans/hobby), [Instant Rollback](https://vercel.com/docs/instant-rollback).

## Essai local avec Docker

Créez `.env` à la racine avec `POSTGRES_PASSWORD` (lettres et chiffres), `JWT_SECRET` et `SEED_PASSWORD`.

```powershell
docker compose up --build
docker compose exec api python seed.py
```

Puis `npm run dev` dans `frontend/`. Si le port 5432 est pris, ajoutez `POSTGRES_PORT=5433`.
