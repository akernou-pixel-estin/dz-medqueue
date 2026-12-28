# Journal des décisions d'architecture

Le sujet impose ce fichier : il remplace un éventuel `DECISIONS.md`.

## ADR-2 : FastAPI, PostgreSQL, React avec Vite
- **Options** : Django REST ou FastAPI ; Next.js ou Vite.
- **Décision** : FastAPI (léger, `/docs` automatique) et Vite (imposé par le sujet).
- **Conséquence** : authentification et administration à écrire nous-mêmes.

## ADR-3 : modélisation et concurrence sur la file
- **Problème** : la secrétaire et le médecin peuvent agir au même instant sur la même file.
- **Options** : verrou en mémoire (perdu avec deux serveurs), numéro de version (l'utilisateur doit recommencer), verrou de ligne PostgreSQL.
- **Décision** : `SELECT ... FOR UPDATE` sur la journée avant toute action, puis relecture des tickets. Des index uniques partiels servent de seconde protection.
- **Conséquence** : une seule action à la fois par journée, ce qui suffit pour un cabinet. Les tests de concurrence demandent un vrai PostgreSQL.

## ADR-4 : prédiction par règles
- **Options** : prototype n8n avec un modèle de langage, modèle entraîné, règles explicables.
- **Décision** : règles en Python. Aucune donnée réelle pour entraîner un modèle, et les données de santé ne doivent pas partir chez un tiers.
- **Conséquence** : poids choisis par hypothèse, réglables. Les résultats de visite sont conservés pour entraîner un modèle plus tard.

## ADR-5 : heures estimées calculées, pas stockées
- **Options** : enregistrer l'heure de chaque ticket et la mettre à jour, ou la recalculer à chaque lecture.
- **Décision** : recalcul par une fonction pure, `compute_schedule`.
- **Conséquence** : jamais d'heure périmée, et la cascade se teste sans base. Le calcul parcourt au plus 200 tickets.

## ADR-6 : intégration externe et performance
- **Besoin** : trajet (OSRM) et pluie (Open-Meteo), gratuits et sans clé, mais sans garantie.
- **Décision** : appels faits par le backend seulement, délai de 2,5 s, cache en base (trajet gardé, météo 30 min), et repli : distance à vol d'oiseau corrigée, météo ignorée. Seules les coordonnées des communes sont envoyées, jamais un nom ni une adresse.
- **Conséquence** : la file marche même si ces services tombent. Un test compte les requêtes SQL pour éviter les N+1.

## ADR-7 : temps réel par relecture régulière
- **Options** : WebSocket, Server-Sent Events, relecture.
- **Décision** : relecture toutes les 4 à 5 secondes, arrêtée quand l'onglet est caché.
- **Conséquence** : simple et compatible avec le serveur gratuit qui s'endort. Quelques secondes de décalage, sans effet pour une attente de plusieurs minutes.

## ADR-8 : sécurité
- **Décision** : mots de passe avec argon2, JWT de 8 heures, rôle relu en base à chaque requête, CORS limité au frontend, 5 essais de connexion par minute et par compte, 30 par adresse, réponses jamais mises en cache, noms de patients absents des journaux d'accès, QR code sans donnée personnelle.
- **Limites connues** : le jeton est dans le navigateur (voir ADR-22), donc lisible en cas de faille XSS (React échappe les textes) ; le compteur d'essais est en mémoire et repart à zéro au redémarrage ; un jeton reste valable jusqu'à son expiration ; un numéro de ticket d'un autre patient renvoie 403 et non 404, ce qui révèle seulement qu'il existe ; un médecin peut chercher tous les patients de son cabinet, mais ne voit que ses propres files.

## ADR-9 : déploiement
- **Décision** : Vercel, Render et Neon, offres gratuites. Migrations lancées au démarrage de l'API. Déploiement seulement si la CI est verte.
- **Conséquence** : premier appel lent après une pause ; l'écran l'explique au lieu de rester vide.

## ADR-10 : ABSENT depuis EN_ATTENTE
- **Problème** : le sujet demande de gérer un absent, mais un patient peut annuler avant d'être appelé.
- **Options** : ajouter un état ANNULE, passer par APPELE, ou permettre EN_ATTENTE vers ABSENT avec une raison.
- **Décision** : la troisième. Les cinq états du sujet sont gardés.
- **Conséquence** : à confirmer avec le professeur. Une ligne à changer dans `state_machine.py` s'il préfère autre chose.

## ADR-11 : gravité par système expert interne
- **Problème** : aider le cabinet à repérer un cas sérieux dans le texte du patient. Le premier cahier des charges l'excluait ; l'équipe a changé d'avis.
- **Options** : modèle de langage en ligne (payant, données de santé chez un tiers), modèle entraîné (aucune donnée réelle), règles pondérées.
- **Décision** : règles dans `domain/severity.py`, avec RapidFuzz (MIT) pour les fautes. Chaque point a une raison affichée. Le niveau est calculé à la lecture, pas stocké.
- **Suite** : complété par l'ADR-19 (symptômes à toucher, EDS-NLP).
- **Limites** : vocabulaire fini, poids choisis par hypothèse et non validés par un médecin. Un texte inconnu est « à lire ». Ce n'est pas un dispositif médical.

## ADR-12 : échange entre deux voisins, avec accord
- **Problème** : tenir compte de la gravité sans casser l'ordre d'arrivée.
- **Options** : trier toute la file par gravité (injuste, imprévisible) ; déplacer sans demander ; proposer un échange.
- **Décision** : `domain/exchange.py` compare les paires voisines avec la règle de Smith (gravité divisée par durée) et propose les plus utiles. Seul l'accord du patient de devant change `rank`.
- **Conséquence** : effet volontairement petit. Un patient peut exagérer son texte : l'accord, l'écart minimum et la limite de deux places réduisent l'effet, sans le supprimer.

## ADR-13 : carte OpenStreetMap
- **Options** : Google Maps (compte de facturation obligatoire), Leaflet avec OpenStreetMap.
- **Décision** : Leaflet (BSD-2) utilisé directement. `react-leaflet` est écarté : sa licence Hippocratic n'est pas une licence libre reconnue. L'itinéraire est un simple lien vers Google Maps, gratuit.
- **Conséquence** : les tuiles publiques conviennent à un projet d'étudiants, pas à un fort trafic. La liste et l'appel marchent sans la carte.

## ADR-14 : documents et photos dans PostgreSQL
- **Options** : disque de Render (effacé à chaque déploiement), service de stockage (compte de plus), base.
- **Décision** : la base, avec des limites strictes. Le type est vérifié sur le contenu, pas sur le nom. Le navigateur réduit les images, ce qui retire leur position GPS.
- **Conséquence** : simple et protégé par les mêmes droits. À déplacer si le volume grandit ; l'offre gratuite de Neon est petite.

## ADR-15 : une urgence avance avec l'accord des patients devant
- **Problème** : le sujet dit « urgence en tête ». Mais si la secrétaire déplace une personne d'un clic, ceux qui attendaient ne comprennent pas.
- **Options** : passage direct ; vote de toute la file ; accord de chaque patient placé devant.
- **Décision** : la troisième. La question part à tous en même temps, pour 5 minutes. L'urgence gagne une place chaque fois que son voisin de devant a accepté. Un refus est définitif. La secrétaire peut noter une réponse donnée de vive voix. En cas de **danger immédiat**, elle peut faire passer la personne en premier, sans attendre.
- **Conséquence** : la règle du professeur reste possible, mais elle devient l'exception. À lui annoncer. Une urgence peut rester bloquée derrière un refus : c'est pourquoi le danger immédiat existe.

## ADR-16 : comptes du cabinet et lien accepté par le médecin
- **Problème** : une secrétaire qui choisit seule son médecin verrait tous ses patients.
- **Décision** : le médecin crée son cabinet ; la secrétaire crée son compte, cherche le médecin et demande à le rejoindre. Elle ne voit rien avant son accord. Le médecin peut rompre le lien.
- **Vérification des médecins** : aucun service public ne permet de contrôler un numéro d'inscription à l'Ordre. Un nouveau médecin est donc affiché « non vérifié ». L'équipe le vérifie à la main avec `python verify_doctor.py <email>`.

## ADR-17 : découpage en 69 wilayas
- **Problème** : 58 ou 69 wilayas ? La loi 26-06 du 4 avril 2026 en a créé onze.
- **Décision** : 69 wilayas et 1 541 communes, dans deux fichiers CSV du dépôt. Aucun service externe à l'inscription. Le nom d'une commune n'est unique que dans sa wilaya.
- **Sources** : [découpage administratif](https://github.com/oussamidat/algerie-decoupage-administratif), [geoalgeria](https://cdn.jsdelivr.net/npm/geoalgeria@2.7.0/README.md), et la presse pour le passage à 69 wilayas ([Horizons](https://www.horizons.dz/2026/04/organisation-territoriale-lalgerie-passe-officiellement-a-69-wilayas/), [Le Provincial](https://leprovincial.dz/nouveau-decoupage-territorial-ce-que-prevoit-le-passage-a-69-wilayas/)).
- **Limites** : coordonnées tirées d'OpenStreetMap (licence ODbL, citée dans l'application). Les 56 spécialités viennent d'une liste faite par l'équipe, pas d'une liste officielle.

## ADR-18 : conditions du jour
- **Problème** : une journée de pluie, de grève ou de ramadan ne se passe pas comme les autres.
- **Décision** : sept critères choisis à l'ouverture (météo, transports, routes, période, affluence, équipe, matériel). `domain/conditions.py` calcule leur effet sur le trajet et la durée, avec une raison affichée. La météo est proposée, la secrétaire décide.
- **Conséquence** : pourcentages choisis par hypothèse, à régler avec de vraies données.

## ADR-19 : lecture médicale avec EDS-NLP
- **Problème** : reconnaître « pas de fièvre » ou « AVC en 2019 » avec notre seul lexique donnait des erreurs.
- **Options** : modèle en ligne (payant, données de santé chez un tiers) ; modèle de langue médical local (trop gros pour un serveur gratuit) ; EDS-NLP, l'outil à règles de l'AP-HP.
- **Décision** : [EDS-NLP](https://github.com/aphp/edsnlp) 0.24.0, licence BSD-3-Clause. Il dit ce qui est nié, ancien ou familial, et repère les maladies qui rendent fragile. Notre lexique garde les signes, l'arabe, la darija et l'anglais. Les symptômes à toucher évitent souvent le texte libre.
- **Conséquence** : environ 170 Mo de mémoire en plus, chargement de 20 s en arrière-plan. S'il est absent, en panne, ou coupé avec `MEDICAL_NLP_ENABLED=false`, le lexique travaille seul.
- **Limites** : EDS-NLP est fait pour les comptes rendus de médecins, pas pour les phrases de patients. Les points de chaque symptôme sont des hypothèses de l'équipe, non validées par un médecin. Sous Python 3.14, une de ses dépendances n'existe pas encore : voir `requirements-py314.txt`.

## ADR-20 : le risque d'absence devient une probabilité
- **Problème** : l'ancien score regardait surtout les absences passées. Un patient âgé, sans voiture, un jour de canicule, sortait « fiable ».
- **Décision** : formule de type régression logistique dans `domain/risk.py`. Départ sur le vrai taux du cabinet, puis chaque fait multiplie la cote. L'âge entre dans le calcul, mais seulement pour aggraver l'effet du temps, jamais seul.
- **Appui** : une étude de l'université Drexel mesure plus de rendez-vous manqués les jours très chauds, surtout après 65 ans ([résumé](https://drexel.edu/news/archive/2024/july/is-climate-change-keeping-patients-from-vital-doctor-appointments)).
- **Limites** : le sens des effets est appuyé, leur taille est notre hypothèse. Il faudra comparer le score aux absences réelles du cabinet, puis régler les poids.

## ADR-21 : la secrétaire tient la file, le médecin prévient
- **Problème** : deux personnes pouvaient ouvrir la journée, appeler et terminer. Dans un cabinet, c'est le travail de la secrétaire.
- **Décision** : l'API refuse ces actions au médecin (403). Il envoie un signal, « j'ai fini » ou « je suis prêt », et son écran change quand la secrétaire agit.
- **Conséquence** : un médecin sans secrétaire ne peut pas tenir de file. À confirmer avec le professeur, car le sujet parle parfois du médecin qui appelle.

## ADR-22 : une session par onglet
- **Problème** : le jeton était partagé par tous les onglets. Se connecter en secrétaire remplaçait le médecin de l'autre onglet, sans le dire. Ses clics partaient sous le mauvais nom et l'API répondait 403.
- **Options** : afficher un avertissement, déconnecter l'autre onglet, ou garder un compte par onglet.
- **Décision** : la troisième. Le jeton de l'onglet est dans `sessionStorage`. Le dernier compte reste dans `localStorage`, pour rouvrir le site sans se reconnecter.
- **Conséquence** : on peut montrer les trois rôles côte à côte sur un seul ordinateur.

## ADR-23 : le patient choisit son jour et son heure
- **Problème** : l'ordre suivait le numéro du ticket. Une personne d'Akfadou qui prenait le ticket 1 à 8 h était première, sans pouvoir être à Béjaïa à temps.
- **Options** : garder le numéro ; un agenda fixe de rendez-vous ; une heure choisie, puis une file vivante le jour même.
- **Décision** : la troisième. `tickets.planned_at` donne l'ordre, `rank` départage deux heures égales. Une journée à venir est créée au premier ticket, puis ouverte par la secrétaire le jour même (`opened_at`). La prise d'une heure verrouille la ligne du médecin : deux demandes au même moment, une seule gagne.
- **Conséquences** : une absence n'avance plus les patients encore chez eux, seulement ceux qui sont arrivés. Le sujet demande un recalcul en cascade : il reste complet pour les retards, et s'applique aux présents pour les absences. À annoncer au professeur, avec le choix de l'heure.
- **Limites** : deux créneaux gardés par jour et 2 heures avant de les rendre sont des valeurs choisies par l'équipe, à régler avec l'usage.

## ADR-24 : plusieurs tickets, et un ticket vérifié avant d'entrer
- **Problème** : un patient avec deux tickets n'en voyait qu'un et croyait l'autre perdu. Et rien ne prouvait que la personne assise était celle du ticket.
- **Décision** : plusieurs tickets sont permis (5 au plus, un par jour et par médecin). Deux passages trop proches demandent une confirmation (`TICKETS_OVERLAP`, puis `overlap_ok`). `tickets.verified_at` et `verified_by` gardent le contrôle ; l'appel ne choisit que des tickets vérifiés.
- **Sécurité** : la règle est dans le service, et dans la base (`ck_ticket_verified_first` : pas de début de consultation sans contrôle).
- **Limites** : le contrôle par carte repose sur la secrétaire. Les 30 minutes et les 5 tickets sont des valeurs choisies par l'équipe. Les tickets d'avant la migration sont considérés vérifiés si l'arrivée était notée.

## ADR-25 : le patient peut partager sa position
- **Problème** : le risque partait de la commune du patient. Une personne encore à 30 minutes, cinq minutes avant son tour, ressemblait à une personne devant la porte.
- **Options** : suivre le téléphone en continu ; demander « où êtes-vous ? » ; envoyer la position de temps en temps, avec accord.
- **Décision** : la troisième. Le navigateur envoie la position toutes les 45 secondes, le jour du passage et tant que la page est ouverte. Le serveur calcule la distance, garde seulement `gps_km` et `gps_at`, et oublie les coordonnées. Au-delà de 10 minutes, l'information est ignorée.
- **Effet** : `TROP_LOIN` augmente le risque selon les minutes qui manquent, `TOUT_PRES` le baisse. Refuser ne coûte aucun point. L'ordre de la file ne change pas, et l'arrivée reste notée à l'accueil.
- **Vie privée** : fermé au départ, accord demandé, arrêt dans les réglages. Le service de trajet ne reçoit jamais cette position : le temps est estimé sur le serveur.
- **Limites** : un site web ne peut pas suivre un téléphone verrouillé. Le trajet est estimé (détour de 35 %, 40 km/h), et une position peut être truquée. Les poids sont des hypothèses.
