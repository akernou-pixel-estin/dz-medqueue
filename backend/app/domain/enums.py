from enum import StrEnum


class Role(StrEnum):
    PATIENT = "PATIENT"
    SECRETAIRE = "SECRETAIRE"
    MEDECIN = "MEDECIN"


class Motif(StrEnum):
    CONTROLE = "CONTROLE"
    CONSULTATION = "CONSULTATION"
    URGENCE = "URGENCE"


class TicketState(StrEnum):
    EN_ATTENTE = "EN_ATTENTE"
    APPELE = "APPELE"
    EN_CONSULTATION = "EN_CONSULTATION"
    TERMINE = "TERMINE"
    ABSENT = "ABSENT"


class UrgencyStatus(StrEnum):
    """Une urgence déclarée par le patient ne compte qu'une fois validée par le cabinet."""

    AUCUNE = "AUCUNE"
    A_VALIDER = "A_VALIDER"
    VALIDEE = "VALIDEE"
    REFUSEE = "REFUSEE"


class VerifiedBy(StrEnum):
    """Comment l'accueil a su que c'était la bonne personne."""

    QR_CODE = "QR_CODE"
    CARTE = "CARTE"  # pièce d'identité, si le téléphone est éteint ou s'il n'y a pas de compte
    ACCUEIL = "ACCUEIL"  # ticket créé au comptoir, la personne étant devant


class UrgencyDecision(StrEnum):
    ACCORD = "ACCORD"
    IMMEDIATE = "IMMEDIATE"
    REFUS = "REFUS"


class AbsenceReason(StrEnum):
    NON_PRESENTE = "NON_PRESENTE"
    ANNULE_PAR_PATIENT = "ANNULE_PAR_PATIENT"
    JOURNEE_CLOTUREE = "JOURNEE_CLOTUREE"


class NotificationKind(StrEnum):
    TICKET_CREE = "TICKET_CREE"
    HEURE_MODIFIEE = "HEURE_MODIFIEE"
    MEDECIN_EN_RETARD = "MEDECIN_EN_RETARD"
    PATIENT_SUIVANT_APPELE = "PATIENT_SUIVANT_APPELE"
    APPELE = "APPELE"
    URGENCE_VALIDEE = "URGENCE_VALIDEE"
    URGENCE_REFUSEE = "URGENCE_REFUSEE"
    ABSENT = "ABSENT"
    JOURNEE_CLOTUREE = "JOURNEE_CLOTUREE"
    ECHANGE_DEMANDE = "ECHANGE_DEMANDE"
    ECHANGE_POSSIBLE = "ECHANGE_POSSIBLE"
    ECHANGE_CEDE = "ECHANGE_CEDE"
    ECHANGE_OBTENU = "ECHANGE_OBTENU"
    ECHANGE_SANS_SUITE = "ECHANGE_SANS_SUITE"
    # Urgence : chaque patient de devant est interrogé.
    URGENCE_DEMANDE = "URGENCE_DEMANDE"
    URGENCE_CEDE = "URGENCE_CEDE"
    URGENCE_AVANCE = "URGENCE_AVANCE"
    URGENCE_DEVANT = "URGENCE_DEVANT"
    # Pour le cabinet.
    JOURNEE_ROUVERTE = "JOURNEE_ROUVERTE"
    CABINET_URGENCE = "CABINET_URGENCE"
    CABINET_ACCORD = "CABINET_ACCORD"
    CABINET_REFUS = "CABINET_REFUS"
    CABINET_ECHANGE = "CABINET_ECHANGE"
    CABINET_ANNULE = "CABINET_ANNULE"
    CABINET_EN_ROUTE = "CABINET_EN_ROUTE"
    CABINET_RETARD = "CABINET_RETARD"
    CABINET_MESSAGE = "CABINET_MESSAGE"
    CABINET_JOURNEE = "CABINET_JOURNEE"
    CABINET_SIGNAL = "CABINET_SIGNAL"
    LIEN_DEMANDE = "LIEN_DEMANDE"
    LIEN_ACCEPTE = "LIEN_ACCEPTE"
    LIEN_REFUSE = "LIEN_REFUSE"
    OUVERTURE_DEMANDE = "OUVERTURE_DEMANDE"
    OUVERTURE_ACCEPTEE = "OUVERTURE_ACCEPTEE"
    OUVERTURE_REFUSEE = "OUVERTURE_REFUSEE"


class ExceptionKind(StrEnum):
    """Une date qui ne suit pas la semaine habituelle du cabinet."""

    OUVERTURE = "OUVERTURE"
    FERMETURE = "FERMETURE"


class DayStatus(StrEnum):
    OUVERT = "OUVERT"
    COMPLET = "COMPLET"
    FERME = "FERME"
    DEMANDE = "DEMANDE"  # ouverture demandée, le médecin n'a pas encore répondu


class ExchangeStatus(StrEnum):
    """Échange de place entre deux voisins : le patient de devant décide."""

    PROPOSE = "PROPOSE"
    ACCEPTE = "ACCEPTE"
    REFUSE = "REFUSE"
    SANS_REPONSE = "SANS_REPONSE"
    ANNULE = "ANNULE"


class ExchangeKind(StrEnum):
    """ECHANGE : proposé par le programme. URGENCE : demandé par le cabinet."""

    ECHANGE = "ECHANGE"
    URGENCE = "URGENCE"


class LinkStatus(StrEnum):
    """Une secrétaire ne voit rien avant l'accord du médecin."""

    EN_ATTENTE = "EN_ATTENTE"
    ACCEPTE = "ACCEPTE"
    REFUSE = "REFUSE"


class Weather(StrEnum):
    SOLEIL = "SOLEIL"
    NUAGES = "NUAGES"
    PLUIE = "PLUIE"
    ORAGE = "ORAGE"
    NEIGE = "NEIGE"
    BROUILLARD = "BROUILLARD"
    VENT = "VENT"
    SABLE = "SABLE"
    CANICULE = "CANICULE"


class Transport(StrEnum):
    NORMAUX = "NORMAUX"
    PERTURBES = "PERTURBES"
    GREVE = "GREVE"


class Roads(StrEnum):
    FLUIDES = "FLUIDES"
    CHARGEES = "CHARGEES"
    COUPEES = "COUPEES"


class Period(StrEnum):
    NORMALE = "NORMALE"
    RAMADAN = "RAMADAN"
    VACANCES = "VACANCES"
    RENTREE = "RENTREE"
    FERIE = "FERIE"


class Crowd(StrEnum):
    CALME = "CALME"
    NORMALE = "NORMALE"
    MARCHE = "MARCHE"
    EPIDEMIE = "EPIDEMIE"


class Team(StrEnum):
    COMPLETE = "COMPLETE"
    REDUITE = "REDUITE"


class Equipment(StrEnum):
    NORMAL = "NORMAL"
    ELECTRICITE = "ELECTRICITE"
    EAU = "EAU"
    INTERNET = "INTERNET"
    APPAREIL = "APPAREIL"


class DoctorSignal(StrEnum):
    """Le médecin prévient ; la secrétaire agit sur la file."""

    FINI = "FINI"
    PRET = "PRET"


class Intensity(StrEnum):
    LEGERE = "LEGERE"
    MOYENNE = "MOYENNE"
    FORTE = "FORTE"


class SeverityLevel(StrEnum):
    A_LIRE = "A_LIRE"  # rien de reconnu : le cabinet doit lire le texte
    FAIBLE = "FAIBLE"
    MOYENNE = "MOYENNE"
    FORTE = "FORTE"


class RiskLevel(StrEnum):
    NOUVEAU = "NOUVEAU"
    FIABLE = "FIABLE"
    A_SURVEILLER = "A_SURVEILLER"
    ELEVE = "ELEVE"
