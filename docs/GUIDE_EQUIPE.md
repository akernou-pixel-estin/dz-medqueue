# Travailler à trois sur GitHub

Règle du sujet : une branche par tâche, puis une pull request relue et approuvée par un autre membre.

## Une seule fois

```powershell
git clone https://github.com/akernou-pixel-estin/dz-medqueue.git
cd dz-medqueue
```

Ensuite, suivre « Lancer sur son ordinateur » dans le [README](../README.md).

Votre nom, et l'adresse `…@users.noreply.github.com` donnée par GitHub (*Settings > Emails*), pour ne pas publier votre vraie adresse :

```powershell
git config user.name "Prénom Nom"
git config user.email "ADRESSE_NOREPLY"
```

## Pour chaque tâche

1. Sur le Kanban, prendre un ticket et le passer dans « En cours ».
2. Partir de la dernière version :

```powershell
git switch main
git pull
git switch -c feat/nom-de-la-tache
```

3. Modifier, puis contrôler :

```powershell
node studio/check.mjs .
```

4. Enregistrer et envoyer :

```powershell
git add -p
git commit -m "feat: ce que j'ai fait"
git push -u origin feat/nom-de-la-tache
```

`git add -p` montre chaque changement. Pour un nouveau fichier : `git add chemin/du/fichier`.

5. Sur GitHub, ouvrir la pull request, choisir un relecteur, passer le ticket dans « En revue ».
6. Le relecteur lit, commente, approuve. On fusionne quand la CI est verte.

## Noms
- Branches : `feat/…`, `fix/…`, `docs/…`, `test/…`.
- Messages : `feat:`, `fix:`, `docs:`, `test:`, puis une phrase courte.

## À ne jamais faire
- Envoyer directement sur `main`.
- Publier un fichier `.env`.
- Approuver une pull request sans l'avoir lue : à l'oral, chacun doit expliquer le code.
