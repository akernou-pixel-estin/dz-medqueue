# Base de données

PostgreSQL, 19 tables. Modèles : `backend/app/models.py`. Migration : `backend/alembic/versions/`.

```mermaid
erDiagram
  wilayas ||--o{ communes : ""
  communes ||--o{ practices : ""
  communes |o--o{ patient_profiles : ""
  communes ||--o{ travel_cache : ""
  communes ||--o| weather_snapshots : ""
  users ||--o| patient_profiles : ""
  users ||--o| staff_profiles : ""
  practices ||--o{ staff_profiles : ""
  specialties |o--o{ staff_profiles : ""
  staff_profiles ||--o{ staff_links : "secrétaire ou médecin"
  staff_profiles ||--o{ consultation_days : "médecin"
  staff_profiles ||--o{ week_hours : "horaires"
  staff_profiles ||--o{ day_exceptions : "date ouverte ou fermée"
  consultation_days ||--o{ tickets : ""
  users |o--o{ tickets : "patient"
  tickets |o--o| tickets : "remplace"
  tickets ||--o{ ticket_events : ""
  tickets ||--o{ notifications : ""
  users ||--o{ notifications : ""
  users ||--o| user_photos : ""
  tickets ||--o{ ticket_files : ""
  tickets ||--o{ exchanges : "cède ou avance"
```

## Règles garanties par la base
Même si le code se trompe, PostgreSQL refuse :

| Règle | Contrainte |
|---|---|
| Deux journées ouvertes pour un médecin | `uq_day_open_per_doctor` (index unique partiel) |
| Deux journées pour le même médecin à la même date | `uq_day_per_doctor` (index unique partiel, journées non closes) |
| Deux patients appelés ou en consultation à la fois | `uq_ticket_active_per_day` (index unique partiel) |
| Deux tickets en cours pour un patient dans une journée | `uq_ticket_open_per_patient` (index unique partiel) |
| Deux fois le même numéro dans une journée | `uq_ticket_number` |
| Redonner deux fois un ticket au même absent | unicité de `previous_ticket_id` |
| Demander deux fois la même chose à la même paire de patients | `uq_exchange_pair` |
| Deux liens entre la même secrétaire et le même médecin | `uq_staff_link` |
| Deux communes du même nom dans une wilaya | `uq_commune_in_wilaya` |
| Pause sans durée, ou durée sans pause | `ck_day_pause_whole` |
| Deux échanges en attente pour le même patient | `uq_exchange_pending_receiver` |
| Absence sans raison, ou raison sans absence | `ck_ticket_absence_reason` |
| Urgence sans décision suivie | `ck_ticket_urgency_motif` |
| Consultation commencée sans ticket vérifié | `ck_ticket_verified_first` |
| Contrôle sans dire comment, ou l'inverse | `ck_ticket_verified_whole` |
| Force de la gêne inconnue | `ck_ticket_intensity` |
| Signal du médecin inconnu | `ck_day_signal` |
| Distance partagée sans son heure, ou négative | `ck_ticket_gps_whole`, `ck_ticket_gps_km` |
| Durée hors de 5 à 120 minutes | `ck_ticket_duration`, `ck_day_*` |

## Choix
- **Les heures estimées ne sont pas stockées** : elles sont recalculées à chaque lecture. Seules la première heure annoncée et la dernière notifiée sont gardées.
- `planned_at`, l'heure choisie, donne l'ordre dans la file. `rank` départage deux heures égales ; `number` ne change jamais. Un échange accepté permute les heures.
- `consultation_days.opened_at` vide : journée à venir, déjà choisie par des patients mais pas encore ouverte.
- `tickets.verified_at` et `verified_by` : quand et comment l'accueil a contrôlé la personne (`QR_CODE`, `CARTE` ou `ACCUEIL`).
- `tickets.gps_km` et `gps_at` : dernière distance partagée et son heure. Les coordonnées ne sont jamais enregistrées. Effacées à l'arrivée, à la fermeture du ticket ou quand le patient arrête.
- `week_hours` garde les horaires de chaque semaine. `day_exceptions` garde une date particulière : vendredi demandé, accepté ou refusé, ou jour fermé.
- `full_name` est une colonne calculée par PostgreSQL à partir du prénom et du nom.
- La gravité et le risque ne sont pas stockés : ils sont recalculés à chaque lecture.
- `tickets.symptoms` est une liste JSON de codes. Le catalogue des symptômes est dans deux fichiers CSV du dépôt (`backend/app/data/`), pas en base : il change avec le code.
- `consultation_days.signal` garde le dernier signal du médecin. Il est effacé quand la secrétaire agit.
- `exchanges.kind` distingue l'échange proposé par le système et la question posée pour une urgence.
- `conditions` est en JSON : une liste courte de critères, vérifiée par l'API, jamais cherchée en SQL.
- États en texte avec contrainte `CHECK` : lisibles, et plus simples à faire évoluer qu'un type `ENUM`.
- Toutes les dates sont en UTC avec fuseau. L'affichage est à l'heure d'Alger.
- Un patient sans compte n'a que son nom et son téléphone sur le ticket (`patient_id` vide).

## Commandes
Depuis `backend/`, environnement activé :

    alembic upgrade head
    python seed.py            # données de démonstration, sans rien effacer
    python seed.py --reset    # efface puis recrée les journées et les tickets
