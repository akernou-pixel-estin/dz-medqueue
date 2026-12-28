# Design de DZ-MedQueue

## Idée directrice : suivre la ligne
À l'hôpital, une ligne de couleur peinte au sol mène au bon service. DZ-MedQueue reprend cette idée.
- Chaque **famille de spécialités** a sa couleur et son dessin, partout les mêmes : recherche, fiche, annuaire, espace du médecin.
- Le patient suit **sa ligne** en bas de l'écran, quand il touche « Afficher la file » (une croix la referme) : un point par personne devant lui, puis lui, puis ceux qui attendent derrière. Quand quelqu'un passe, il avance d'un point.

Cette ligne est l'élément marquant. Autour d'elle, tout reste simple. Aucun personnage n'est dessiné : les images sont les photos choisies par l'équipe.

## Trois espaces, trois formes
| Espace | Appareil | Forme | Question de l'écran principal |
|---|---|---|---|
| Patient | téléphone | une heure en très grand, sa place en direct et le menu en bas, même sur ordinateur | Quand dois-je partir ? |
| Secrétaire | ordinateur | menu en haut, file en tableau, notifications à droite | Qui est là, qui est le suivant, qui a besoin de moi ? |
| Médecin | ordinateur ou tablette | le même menu en haut ; un patient occupe l'écran | Qui est devant moi ? |

Le médecin a cinq pages, chacune pour une chose : **Consultation** (maintenant), **Suivi du jour** (ce que la secrétaire a préparé, du matin au soir), **Mes patients** (leurs visites), **Mon activité** (les chiffres), **Mon cabinet** (adresse et secrétariat).

La secrétaire et le médecin partagent la même barre (`staff/TopBar.tsx`). La page ouverte est un onglet de dossier : il prend la couleur de la page et s'y rattache.

## Photos
| Photo | Place |
|---|---|
| `imgpauto` | connexion et inscription du patient |
| `imgmsauto 1`, `imgmsauto 2` | connexion et inscription du cabinet |
| `imgpqueee` | ticket du patient |

**Demande de l'équipe (23 décembre 2026)** : les photos sont mariées à la page. Elles se fondent vers le formulaire (ou vers le bas sur téléphone), et sont teintées par la couleur nuit pour avoir l'air de la même série. Un texte peut être posé dessus, seulement sur un voile nuit qui garantit sa lecture.

Connexion du cabinet : une seule photo et une seule connexion pour les deux métiers. En bas, deux boutons de couleurs différentes : « Inscrire mon cabinet » (nuit) et « Créer un compte secrétaire » (vert clair).

Menus du cabinet : aucune icône n'est commune aux deux métiers. Réglages et profil du cabinet sont des pages d'ordinateur ; ceux du patient restent en une colonne.

## Verre
Autre demande de l'équipe, fabriquée dans `index.css` sans paquet ajouté.
- `glossy` : bouton teinté, avec un reflet en haut et une lumière qui passe au survol. Pour l'action principale.
- `glass` : surface claire translucide. Boutons secondaires, menu du bas, choix de langue, bandeau d'arrivée d'un message.
- `glass-night` : la même, sur une photo ou sur la nuit.

Si l'appareil demande moins de transparence, tout devient plein. Le contraste du texte reste d'au moins 4.5:1.

## Menu du patient
Une bulle flottante, au-dessus du contenu, qui ne prend pas toute la largeur. La pastille glisse vers la page ouverte. La place dans la file est dans une seconde bulle, juste au-dessus.

## Numéros de téléphone
Le numéro est toujours écrit en entier. Une couleur par propriétaire : **cabinet en vert, médecin en bleu, secrétaire en rose**. Le numéro de la secrétaire n'est visible que par ses médecins.

## Notifications
Une liste rangée par jour, puis une page par message. Ouvrir un message le marque lu, lui seul. Ce qui attend une réponse est en haut, et on répond sur place. Sur ordinateur : liste et message côte à côte, ou plein écran.

## La place en direct
Un grand chiffre dit combien de personnes sont avant. À côté, la ligne : le premier point clignote quand un patient est chez le médecin, celui du patient porte un halo. Le chiffre change avec un court mouvement. L'écran relit la file toutes les 4 à 5 secondes.

## Les deux scores
Gravité et risque de ne pas venir ont la même forme : un nombre, un mot, puis chaque raison avec ses points. On peut refaire l'addition. Le risque finit par un conseil.

## Couleurs
Toutes sont des variables CSS dans `frontend/src/index.css`, avec une valeur de jour et une de nuit. Aucun composant n'écrit une couleur d'interface en dur, sauf dans les dessins et la carte.

Logo : `logo/nouveau logo .png` est l'original choisi par l'équipe, redessiné en vectoriel (`logo/nouveau-logo-jour.svg`, `nouveau-logo-nuit.svg`). Deux verts le jour (#024228, #72C792), tout blanc en mode nuit et sur une photo. L'icône du téléphone (`icone.svg`) garde un fond blanc.

| Jeton | Jour | Nuit | Usage |
|---|---|---|---|
| `ground` | #E4EEE9 | #0D1A1D | Fond de page |
| `sheet` | #FFFFFF | #17292D | Zone de travail |
| `tint`, `line` | #D6E9E2, #C6D6D0 | #20403F, #34494D | Fond choisi, séparations |
| `ink`, `ink-2` | #10262A, #435758 | #EBF3F0, #AEC1BD | Textes |
| `brand` | #0C6A68 | #45BDAE | Action principale |
| `night` | #123A40 | #0A2F35 | Ticket, barre du cabinet, résumé de la journée |
| `mint`, `on-mint` | #72C792, #00301C | les mêmes | La touche claire du logo : points, compteurs, choix en cours, ce qui attend une réponse |

### Teintes
L'attribut `data-tone` donne à un bloc sa teinte : `tone`, `tone-soft` (fond), `tone-line`, `tone-ink` (texte), `on-tone` (texte posé dessus).

| Teinte | Sens |
|---|---|
| `leaf` vert | arrivé, en consultation, terminé, accepté |
| `sky` bleu | en route |
| `mint` vert clair | appelé, question posée |
| `sun` orange | seulement le niveau moyen d'une échelle vert, orange, rouge (gravité, risque, conditions du jour) |
| `alert` rouge | absent, urgence, refus |
| `mute` gris | annulé, pas encore arrivé |
| `GENERALE`, `COEUR`, `FEMME_ENFANT`, `VENTRE`, `TETE`, `OS_PEAU`, `CHIRURGIE`, `DENTS`, `EXAMENS` | familles de spécialités |

Un état n'est jamais donné par la couleur seule : il y a toujours un mot.

### Graphiques
Reçus #008A6C et absents #C4452F le jour, #2FA393 et #D9634D la nuit. Ces paires ont passé un contrôle automatique pour les daltoniens. La carte des heures n'utilise qu'une couleur, du clair au foncé.

## Dans la file, une forme par question
Toutes les étiquettes avaient la même forme : on ne savait pas quoi lire. Maintenant :

| Question | Forme | Place |
|---|---|---|
| Est-il arrivé ? | bloc plein (oui) ou pointillé (non), qui est aussi le bouton pour noter l'arrivée | tout à gauche |
| À quelle heure ? | grand chiffre | ensuite |
| Est-ce grave ? | une à trois barres | colonne Gravité |
| Risque de ne pas venir ? | un pourcentage, et le mot dessous | tout à droite |
| Urgence ? | drapeau rouge, et un encadré au-dessus de la file | visible sans défiler |
| En consultation ? | bandeau vert | au-dessus de la file |

## Typographie
Une famille, **Readex Pro**, dessinée pour le latin et l'arabe. L'heure est le plus grand texte. Chiffres tabulaires. Pas de majuscules pour les étiquettes.

## Formes
- Espacement : 4, 8, 12, 16, 20, 24, 32.
- Rayons : 6 px pour une étiquette, 10 px pour un champ, 15 px pour un bouton, 18 px pour une zone.
- Une seule ombre, pour ce qui flotte.
- Icônes Phosphor avec un mot à côté. Exceptions, avec un nom pour les lecteurs d'écran : cloche, réglages du médecin, envoyer, fermer.

## Réglages de l'utilisateur
Mode nuit (ou comme l'appareil), taille du texte, **mode simple** (l'essentiel en plus grand : les blocs marqués `extra` disparaissent), moins d'animations, son, notification de l'appareil.

## Mouvement
Trois mouvements ont un sens : le clignotement de la place en direct, la lampe du patient appelé, une ligne de la file qui glisse vers sa nouvelle place. Tout s'arrête avec `prefers-reduced-motion` ou le réglage « Moins d'animations ». Les bilans se dessinent une fois à l'ouverture : les colonnes poussent, les chiffres montent. Toucher une journée fait arriver ses patients un par un. Les autres blocs n'apparaissent pas en animation.

## Bilan
Chaque bloc pose une question en français courant, donne la réponse en chiffres, puis la montre. En haut, un seul conseil, avec le chiffre qui le justifie. Deux périodes de tailles trop différentes ne sont pas comparées.

La secrétaire et le médecin n'ont pas les mêmes questions. **Bilan du cabinet** (secrétaire) : attente, absences, heures chargées en trois mots (calme, moyen, chargé). **Mon activité** (médecin) : patients vus, temps par patient, heures de consultation, motifs, durées prévues et réelles.

## Voix
Français simple, vouvoiement, verbes d'action. « Vers 10:40 », jamais « 10:42 précises ». Une erreur dit ce qui s'est passé et quoi faire.
