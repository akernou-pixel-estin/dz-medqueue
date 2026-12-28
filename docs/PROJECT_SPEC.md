# DZ-MedQueue : cahier des charges

File d'attente médicale à distance. Le patient choisit un jour et une heure, reçoit un ticket, attend chez lui et suit son passage en direct.

Ce n'est pas un simple agenda de rendez-vous : le jour même, la file reste vivante. Retard, absence et urgence recalculent toutes les heures. (Règle changée le 23/12/2026, **à annoncer au professeur**.)

Projet GL 2025/2026, 3 étudiants, 2 sprints de 2 semaines, outils gratuits seulement. Priorité : les exigences du sujet, puis la prédiction, puis les ajouts.

## Rôles
- **Patient** : prend un ticket, suit son passage, prévient le cabinet.
- **Secrétaire** : tient la file. Elle seule ouvre, règle et clôture la journée, appelle, fait entrer et sortir, note les arrivées et les absences. Elle travaille sur un ordinateur.
- **Médecin** : crée son cabinet, accepte ses secrétaires, voit la journée préparée. Il prévient (« j'ai fini », « je suis prêt », retard, message) et son écran suit ce que fait la secrétaire.

| Action | Secrétaire | Médecin |
|---|---|---|
| Ouvrir, clôturer la journée | oui | non |
| Météo, transports, places assises | oui | il les voit |
| Horaires, pause, durées, maximum de tickets | oui | oui |
| Appeler, commencer, terminer, absent, arrivée | oui | non |
| Prévenir : j'ai fini, je suis prêt | non | oui |
| Régler les horaires de la semaine | oui | oui |
| Demander l'ouverture d'un vendredi ou d'un samedi, fermer une date | oui | non |
| Accepter ou refuser cette ouverture | non | oui |
| Annoncer un retard, allonger une consultation, décider d'une urgence | oui | oui |
| Ouvrir les documents du patient | non | oui |

Un médecin sans secrétaire ne peut donc pas tenir de file : son écran l'explique.

## Exigences du sujet
1. Authentification et rôles.
2. Création d'une journée de consultation.
3. Prise de ticket en ligne, avec QR code.
4. Tableau de bord temps réel et appel du suivant.
5. Durées : contrôle 10 min, consultation 20 min ; urgence en tête (voir « Urgences »).
6. Recalcul en cascade des heures après une absence ou un retard.
7. Machine à états stricte.
8. Import CSV des spécialités et durées, avec rapport des lignes rejetées.

## Jour et heure (demande de l'équipe, 23/12/2026, à annoncer au professeur)
- Chaque médecin a des horaires de semaine, du dimanche au jeudi. Vendredi et samedi sont fermés.
- Pour ouvrir un vendredi ou un samedi, la secrétaire demande et le médecin accepte. L'accord vaut pour cette date seulement.
- Le patient voit aujourd'hui et les 7 jours suivants. Il peut avoir plusieurs tickets, 5 au plus, et un seul par jour chez le même médecin.
- Tous ses tickets en cours sont sur son accueil. Deux passages trop proches (moins de 30 min entre les deux) : l'application avertit, le patient change l'heure ou garde les deux.
- Une heure est proposée si le trou est assez long pour son motif. Pour aujourd'hui, seulement après son trajet et 10 min de marge.
- Les heures libres avant son arrivée estimée ne sont pas cachées : le jour reste « Ouvert », et le patient les voit s'il dit être déjà près du cabinet.
- Un jour fermé puis rouvert : les patients dont le ticket a été fermé sont prévenus et peuvent reprendre une heure. Leur ancienne heure n'est pas gardée.
- Semaine complète : on le dit, et on montre les médecins de la même spécialité, le plus tôt en premier.
- Deux créneaux par jour sont gardés pour les gravités fortes, puis rendus à tous 2 heures avant. Le patient n'en est pas informé.
- La secrétaire peut réserver une heure pour une personne au téléphone, ou fermer une date : les patients sont prévenus.
- Un changement d'horaires ne déplace jamais un ticket déjà pris.
- L'heure de fin est obligatoire à l'ouverture. La secrétaire ouvre la journée le matin même. C'est là que commence la file en direct.

## Ticket vérifié (demande de l'équipe, 23/12/2026)
- Personne n'entre chez le médecin sans ticket vérifié à l'accueil. « Appeler le suivant » saute les tickets non vérifiés : ils gardent leur place.
- La secrétaire lit le QR code : l'arrivée est notée et le ticket vérifié en même temps. Le code d'un autre ticket est refusé.
- Téléphone éteint : la date de naissance de la carte d'identité doit être celle du compte. Si le compte n'a pas de date, la secrétaire compare le nom.
- Patient sans compte : il n'a pas de QR code. La secrétaire compare le nom avec la carte. S'il est ajouté au comptoir, il est déjà vérifié.
- Mauvaise personne : la secrétaire la retire, les suivants passent.

## Machine à états
| De | Vers |
|---|---|
| EN_ATTENTE | APPELE, ABSENT |
| APPELE | EN_CONSULTATION, ABSENT |
| EN_CONSULTATION | TERMINE |

TERMINE et ABSENT sont définitifs. Toute autre transition est refusée.

**Interprétation à confirmer avec le professeur** : ABSENT est aussi permis depuis EN_ATTENTE. Sans cela, un patient qui annule ou un absent signalé avant l'appel bloquerait la file. La raison est enregistrée : non présenté, annulé par le patient, journée clôturée.

## Règles de la file
- Ordre : urgences validées, puis **heure choisie**, sauf échange accepté par le patient de devant. À heure égale, le numéro de ticket. On appelle le premier patient **présent**.
- Une personne déjà au cabinet prend le premier trou assez long, sinon elle passe après le dernier. Elle ne retarde personne. Plus de temps avant la fermeture : on propose un autre jour.
- Un patient encore chez lui n'est jamais avancé avant l'heure qu'il a choisie. S'il est arrivé, il peut passer plus tôt.
- Un patient en route garde sa place et reste EN_ATTENTE. S'il est dépassé, il est prévenu une fois.
- Un absent qui revient reçoit un nouveau ticket en fin de file, une seule fois par ticket.
- Annuler avant l'appel n'est pas une absence. Trois annulations au plus par jour et par médecin.
- Un ticket absent ou annulé libère son heure et sa place dans le nombre maximum.
- Un message est envoyé quand l'heure change de 10 minutes ou plus.
- Une journée oubliée ouverte n'est plus visible des patients le lendemain ; le cabinet peut la clôturer.

## Urgences (demande de l'équipe, 22/12/2026, à annoncer au professeur)
- La secrétaire choisit : **demander aux patients devant**, **danger immédiat** ou **pas une urgence**.
- Demande : chaque patient devant reçoit la question sur son appareil et a 5 minutes. L'urgence avance d'une place quand son voisin de devant accepte. Sans accord, elle ne bouge pas.
- La secrétaire peut noter une réponse donnée de vive voix, surtout pour les patients sans compte.
- Danger immédiat : la personne passe en premier tout de suite. C'est la règle « urgence en tête » du sujet.

## Comptes du cabinet
- Médecin : identité, spécialité, numéro d'inscription à l'Ordre, cabinet. Affiché « non vérifié » jusqu'au contrôle de l'équipe.
- Secrétaire : identité, puis recherche de son médecin. Elle n'a accès à rien avant l'accord du médecin.
- Entrée séparée de celle des patients : `/cabinet`.

## Ouverture de la journée
- Horaires, pause, durées, nombre maximum de tickets, places assises, message aux patients.
- Sept critères : météo, transports, routes, période, affluence, équipe, matériel. Ils changent le trajet conseillé ou la durée des consultations, avec la raison.
- Retard du médecin : choix rapides, minutes au choix ou heure d'arrivée. Tout est recalculé et les patients sont prévenus.

## Prédiction du risque d'absence (accord du professeur, 20/12/2026)
- Le score est une **probabilité en pour cent**. Départ : le vrai taux d'absence du cabinet, corrigé par l'historique du patient (365 jours). Puis chaque fait du jour multiplie la cote, comme dans une régression logistique.
- Forte chaleur, patient âgé, sans voiture : les trois ensemble donnent un grand risque, même sans absence passée. **L'âge seul ne compte jamais** : il aggrave seulement l'effet du mauvais temps.
- Chaque raison est affichée avec ses points. Leur somme est le score.
- Niveaux : nouveau, fiable, à surveiller (30 %), risque élevé (50 %).
- Le cabinet reçoit un conseil : appeler, proposer un accompagnement, vérifier la route, demander une confirmation.
- Ce score ne change **jamais** l'ordre de la file. Visible par le cabinet seulement. Désactivable avec `RISK_ENABLED`.

## Gravité et échange de place (demande de l'équipe, 22/12/2026, à annoncer au professeur)
Deux « IA » internes : des systèmes de règles explicables, pas des modèles entraînés. Aucun texte ne sort du serveur.

**1. Gravité.** À la prise du ticket, le patient touche ses symptômes dans une liste, dit s'il est gêné un peu, moyennement ou beaucoup, et peut écrire avec ses mots.
- 192 symptômes, choisis selon la spécialité et le motif. Chacun a ses points.
- Texte compréhensible : l'IA interne ajoute des points. Elle cherche des signes en français, arabe, darija et anglais. En français, EDS-NLP (AP-HP) écarte ce qui est nié ou ancien.
- Texte illisible : l'IA n'ajoute rien. Les symptômes touchés comptent toujours.
- Résultat : un score sur 100 avec ses raisons, et un niveau faible, moyenne, forte, ou « à lire » si rien n'est connu. Un texte non reconnu n'est jamais dit bénin.
- Le cabinet voit le niveau et ses raisons. Le patient ne le voit pas. Ce n'est pas un diagnostic.
- Un signe grave affiche d'abord les numéros 14 et 115.

**2. Échange.** L'heure choisie reste la règle. Le système propose seulement d'échanger deux patients **voisins**.
- Condition : au moins 20 points d'écart sur 100, et le patient qui avance peut être là à temps.
- Le patient de devant répond oui ou non. Rien ne bouge sans son accord. Sans réponse en 15 minutes, il garde sa place.
- Celui de derrière est prévenu : « peut-être plus tôt, à confirmer ». S'il n'y a pas d'accord, son heure ne change pas.
- Une seule demande par ticket. Un patient avance de deux places au plus. Personne ne sait qui est l'autre.
- Désactivable avec `EXCHANGE_ENABLED`.

## Recherche, documents et profil
- 69 wilayas, 1 541 communes, 56 spécialités.
- Recherche par nom, spécialité, commune ou cabinet, avec carte OpenStreetMap, appel direct et lien d'itinéraire.
- « Autour de moi » : la position reste dans le navigateur.
- Position partagée, si le patient accepte, le jour de son passage et tant que l'application est ouverte. Le cabinet voit la distance et le temps de trajet. Loin avec peu de temps : le risque monte. Tout près : il baisse. L'ordre de la file ne change pas.
- Mot de passe : 10 caractères, une majuscule, une minuscule, un chiffre et un signe, tapé deux fois.
- Wilaya et commune facultatives pour le patient : « Je préfère ne pas répondre » grise les deux listes.
- Trois documents par ticket, 5 Mo chacun, PDF ou image. Seul le médecin de la journée les ouvre. Ils sont effacés après 30 jours, à l'ouverture d'une journée du cabinet.
- Voiture ou non : demandé à chaque ticket.
- Profil : photo, nom, date de naissance, téléphone, commune. Page Réglages : langue, mode nuit, taille du texte, mode simple, animations, son, mot de passe, déconnexion.

## Chaque donnée demandée sert
| Donnée | Utilisée pour |
|---|---|
| Date de naissance | gravité (65 ans et plus), effet du mauvais temps sur le risque |
| Commune | trajet, heure de départ, distance dans le risque |
| Position partagée (facultative) | heure de départ, temps de trajet, risque |
| Voiture ou non | heure de départ, risque |
| Symptômes, force de la gêne, texte | gravité, échange de place, lecture par le médecin |
| Motif | durée de la consultation, liste des symptômes |
| Météo, transports, routes, période | trajet conseillé, risque |
| Affluence, équipe, matériel | durée des consultations |
| Places assises | nombre de personnes présentes par rapport aux places |
| « Je pars », arrivée | risque en direct, choix du suivant |

## Ajouts retenus
- Heure de départ conseillée, seulement si la commune est connue.
- Bilan du médecin et du cabinet.
- Fiche de chaque patient : ses visites dans le cabinet, ajout direct à la file.
- Messages entre la secrétaire et le médecin.
- Français, anglais et arabe (droite à gauche).
- Orientation vers le 14 ou le 115 avant une urgence. Aucun diagnostic.

## Hors périmètre
Dossier médical (diagnostics, antécédents), ordonnances, paiement, vidéo, chatbot, application native, SMS, diagnostic automatique.
