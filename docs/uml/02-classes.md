# 2. Classes

Les entités viennent de `backend/app/models.py`. Les règles sont des fonctions pures de `backend/app/domain/`.

```mermaid
classDiagram
  class User {
    +int id
    +str email
    +str password_hash
    +Role role
    +str first_name
    +str last_name
    +str full_name
    +datetime photo_at
    +str phone
  }
  class PatientProfile {
    +date birth_date
  }
  class UserPhoto
  class TicketFile {
    +str name
    +str media_type
    +int size
  }
  class Exchange {
    +ExchangeKind kind
    +ExchangeStatus status
    +datetime expires_at
  }
  class StaffProfile {
    +str order_number
    +datetime verified_at
  }
  class StaffLink {
    +LinkStatus status
    +datetime answered_at
  }
  class Wilaya {
    +int code
    +str name_fr
    +str name_ar
  }
  class Practice {
    +str name
    +str address
    +str phone
    +float latitude
    +float longitude
  }
  class Commune {
    +str name_fr
    +str name_ar
    +float latitude
    +float longitude
  }
  class Specialty {
    +str code
    +str family
    +int control_minutes
    +int consultation_minutes
  }
  class WeekHours {
    +int weekday
    +time opens
    +time closes
    +time pause_at
    +int pause_minutes
  }
  class DayException {
    +date day
    +ExceptionKind kind
    +LinkStatus status
    +time opens
    +time closes
  }
  class ConsultationDay {
    +date day
    +datetime starts_at
    +datetime opened_at
    +datetime closed_at
    +datetime resume_at
    +int control_minutes
    +int consultation_minutes
    +int emergency_minutes
    +int max_tickets
    +datetime ends_at
    +datetime pause_at
    +int seats
    +str note
    +dict conditions
    +DoctorSignal signal
    +datetime signal_at
  }
  class Ticket {
    +int number
    +datetime planned_at
    +int rank
    +list symptoms
    +Intensity intensity
    +str description
    +bool has_vehicle
    +str code
    +str patient_name
    +Motif motif
    +int duration_minutes
    +UrgencyStatus urgency
    +bool priority
    +TicketState state
    +AbsenceReason absence_reason
    +bool absence_excused
    +datetime arrived_at
    +datetime verified_at
    +VerifiedBy verified_by
    +float gps_km
    +datetime gps_at
    +datetime initial_estimate_at
  }
  class TicketEvent {
    +TicketState from_state
    +TicketState to_state
    +datetime at
  }
  class Notification {
    +NotificationKind kind
    +dict payload
    +datetime read_at
  }
  class TicketState {
    <<enumeration>>
    EN_ATTENTE
    APPELE
    EN_CONSULTATION
    TERMINE
    ABSENT
  }
  class Role {
    <<enumeration>>
    PATIENT
    SECRETAIRE
    MEDECIN
  }
  class QueueState {
    <<service>>
    +recompute()
    +ordered()
    +next_id
    +end_at
    +is_full
  }
  class QueueEngine {
    <<module>>
    +waiting_order()
    +next_to_call()
    +compute_schedule()
    +overtaken_by()
  }
  class StateMachine {
    <<module>>
    +check_transition()
  }
  class Risk {
    <<module>>
    +assess()
  }

  class Severity {
    <<module>>
    +assess_severity()
  }
  class Symptoms {
    <<module>>
    +for_specialty(code)
    +chosen(codes)
  }
  class MedicalReader {
    <<service>>
    +reader() EDS-NLP ou rien
  }
  class ConditionRules {
    <<module>>
    +travel_factor()
    +duration_factor()
  }
  class ExchangeEngine {
    <<module>>
    +best_exchanges()
  }

  User "1" -- "0..1" PatientProfile
  User "1" -- "0..1" UserPhoto
  Ticket "1" *-- "0..3" TicketFile
  Ticket "1" -- "*" Exchange : cède ou avance
  QueueState ..> Severity
  Severity ..> Symptoms
  QueueState ..> MedicalReader
  QueueState ..> ExchangeEngine
  QueueState ..> ConditionRules
  User "1" -- "0..1" StaffProfile
  Practice "1" o-- "*" StaffProfile
  Specialty "0..1" -- "*" StaffProfile
  StaffProfile "1" -- "*" StaffLink : secrétaire
  StaffProfile "1" -- "*" StaffLink : médecin
  Wilaya "1" *-- "*" Commune
  Commune "1" -- "*" Practice
  Commune "0..1" -- "*" PatientProfile
  StaffProfile "1" -- "*" ConsultationDay : médecin
  StaffProfile "1" *-- "0..5" WeekHours : horaires
  StaffProfile "1" *-- "*" DayException : date particulière
  ConsultationDay "1" *-- "*" Ticket
  User "0..1" -- "*" Ticket : patient
  Ticket "0..1" -- "0..1" Ticket : remplace
  Ticket "1" *-- "*" TicketEvent
  Ticket "1" -- "*" Notification
  User "1" -- "*" Notification
  User --> Role
  Ticket --> TicketState
  QueueState o-- ConsultationDay
  QueueState o-- Ticket
  QueueState ..> QueueEngine
  Ticket ..> StateMachine
  Ticket ..> Risk
```
