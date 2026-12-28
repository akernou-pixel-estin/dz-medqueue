# 1. Cas d'utilisation

```mermaid
flowchart LR
  P([Patient])
  S([Secrétaire])
  M([Médecin])

  subgraph DZ-MedQueue
    A7(Chercher un médecin, l'appeler, voir la carte)
    A8(Choisir ses symptômes, écrire, joindre des documents)
    A9(Céder ou garder sa place)
    A10(Gérer son profil et ses réglages)
    A1(Créer un compte)
    A0(Se connecter)
    A2(Prendre un ticket)
    A11(Choisir un jour et une heure)
    A3(Suivre son heure et son départ conseillé)
    A4(Prévenir : je pars, je ne viens plus)
    A5(Montrer son QR code)
    A6(Déclarer une urgence)

    B1(Ouvrir, régler, clôturer une journée)
    B9(Régler les horaires de la semaine)
    B10(Demander l'ouverture d'un vendredi, fermer une date)
    B11(Réserver une heure au téléphone)
    B8(Ajuster ses horaires et durées)
    B2(Noter une arrivée et vérifier le ticket par QR code)
    B3(Ajouter un patient sans compte)
    B4(Traiter une urgence)
    B7(Demander à rejoindre un médecin)
    B5(Marquer absent, redonner un ticket)
    B6(Consulter les patients et le risque d'absence)

    C1(Appeler le suivant)
    C2(Commencer, terminer une consultation)
    C8(Prévenir : j'ai fini, je suis prêt)
    C3(Annoncer un retard)
    C4(Consulter le bilan)
    C5(Ouvrir les documents du patient)
    C6(Créer son cabinet)
    C7(Accepter une secrétaire)
    C9(Accepter ou refuser un vendredi)
    G(Estimer la gravité)
    X(Proposer un échange)
    R(Recalculer toutes les heures)
  end

  P --- A1 & A2 & A3 & A4 & A5 & A6 & A7 & A8 & A9 & A10
  S --- B1 & B2 & B3 & B4 & B5 & B6 & B7 & B9 & B10 & B11 & C1 & C2 & C3 & C4
  M --- B4 & B6 & B8 & B9 & C9 & C3 & C4 & C5 & C6 & C7 & C8
  S & M --- A10
  A2 -. include .-> A8
  A2 -. include .-> A11
  C9 -. extend .-> B10
  A8 -. include .-> G
  X -. extend .-> R
  A9 -. extend .-> X
  A9 -. extend .-> B4
  A2 & B1 & B4 & B5 & C1 & C3 -. include .-> R
  A2 & A3 & B1 & C1 -. include .-> A0
  A6 -. extend .-> A2
```

La secrétaire agit seulement sur les médecins qui l'ont acceptée. Un médecin n'agit que sur ses propres journées (`check_day_access`), et ne fait pas avancer la file : il prévient.
