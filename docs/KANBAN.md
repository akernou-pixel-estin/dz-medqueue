# Tâches à mettre dans le Kanban

Préparation du tableau GitHub Projects. Rien n'est commencé, sauf mention contraire.
Colonnes : À faire, En cours, En revue, Terminé.

L'application a été écrite avant l'ouverture du dépôt. Ces tâches sont le travail qui reste réellement :
elles ne servent pas à raconter autrement ce qui a déjà été fait.

Chaque membre choisit un lot (A, B ou C). Une tâche = une branche = une pull request, relue par le membre indiqué.
Tailles : S (moins de 2 h), M (une demi-journée), L (une journée). Ce sont des estimations.

## Lot A : mise en ligne et base

| Tâche | Taille | Fini quand | Relu par |
|---|---|---|---|
| A1. Relire `DEPLOYMENT.md` avec ce qui s'est vraiment passé | S | le guide correspond aux écrans réels | B |
| A2. Régler et vérifier `TRUSTED_PROXY_HOPS` en ligne | M | six erreurs en Wi-Fi ne bloquent pas la 4G | C |
| A3. Mesurer la mémoire et le réveil de l'API sur Render | S | valeurs mesurées écrites dans `DEPLOYMENT.md` | B |
| A4. Vérifier le schéma de base et les diagrammes UML face au code | M | chaque écart est corrigé | C |
| A5. Protéger `main` : pull request, une approbation, CI verte | S | un envoi direct sur `main` est refusé | B |

## Lot B : essais réels et qualité

| Tâche | Taille | Fini quand | Relu par |
|---|---|---|---|
| B1. Essayer l'espace patient sur deux vrais téléphones | M | défauts notés avec captures, puis corrigés | A |
| B2. Scanner le QR avec une vraie caméra | S | le ticket est reconnu, ou le défaut est corrigé | C |
| B3. Ajouter les tests unitaires du frontend (`lib/time.ts`) | M | `npm test` existe et tourne dans la CI | A |
| B4. Essai complet à trois : patient, secrétaire, médecin en même temps | M | compte rendu dans `docs/testing/` | C |

## Lot C : langues et documents

| Tâche | Taille | Fini quand | Relu par |
|---|---|---|---|
| C1. Relire tous les textes arabes | M | corrections dans les traductions | A |
| C2. Relire tous les textes anglais | S | corrections dans les traductions | B |
| C3. Ramener `ADR.md` à 1 ou 2 pages, avec 2 ou 3 choix | M | chaque membre sait expliquer les choix | A |
| C4. Compléter le README : liens, membres, rôles | S | plus aucun « à compléter » | B |
| C5. Préparer les 8 à 12 slides | M | une répétition faite à trois | A et B |

## À faire ensemble

- Bilans `SPRINT_1.md` et `SPRINT_2.md`, avec les vraies dates et les vrais obstacles.
- Répétition de l'oral : chacun explique une partie du code qu'il n'a pas écrite.
