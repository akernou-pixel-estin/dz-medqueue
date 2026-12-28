// Seul endroit qui appelle l'API. Les types viennent du contrat (npm run types).
import { create } from 'zustand';
import type { components } from './schema';

type Schemas = components['schemas'];
export type DayPatch = Schemas['DayPatch'];
export type User = Schemas['UserOut'];
export type Session = Schemas['SessionOut'];
export type Commune = Schemas['CommuneOut'];
export type Wilaya = Schemas['WilayaOut'];
export type Specialty = Schemas['SpecialtyOut'];
export type Doctor = Schemas['DoctorOut'];
export type PatientTicket = Schemas['PatientTicketOut'];
export type Position = Schemas['PositionOut'];
export type Notice = Schemas['NotificationOut'];
export type Queue = Schemas['QueueOut'];
export type Day = Schemas['DayOut'];
export type StaffTicket = Schemas['StaffTicketOut'];
export type TicketDetail = Schemas['TicketDetailOut'];
export type StaffMember = Schemas['StaffMember'];
export type PatientRow = Schemas['PatientOut'];
export type DayStats = Schemas['StatsOut'];
export type PracticeStats = Schemas['PracticeStatsOut'];
export type Risk = Schemas['RiskOut'];
export type Severity = Schemas['SeverityOut'];
export type TicketFile = Schemas['FileOut'];
export type Motif = Schemas['Motif'];
export type Conditions = Schemas['DayConditions'];
export type DayAdvice = Schemas['DayAdviceOut'];
export type PatientRecord = Schemas['PatientRecordOut'];
export type DirectoryDoctor = Schemas['DirectoryDoctor'];
export type TeamLink = Schemas['LinkOut'];
export type Symptom = Schemas['SymptomOut'];
export type Intensity = Schemas['Intensity'];
export type DoctorSignal = Schemas['DoctorSignal'];
export type Agenda = Schemas['AgendaOut'];
export type Week = Schemas['WeekOut'];
export type WeekDay = Schemas['WeekDayOut'];
export type Hours = Schemas['WeekdayIn'];
export type UrgencyDecision = Schemas['UrgencyDecision'];

const BASE = (import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8010').replace(/\/$/, '');
const TOKEN_KEY = 'medqueue.token';
const SLOW_AFTER_MS = 3000;
const TIMEOUT_MS = 60_000; // le serveur gratuit met environ 30 s à se réveiller

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** Requêtes lentes en cours : l'interface explique alors que le serveur se réveille. */
export const useNetwork = create<{ slow: number }>(() => ({ slow: 0 }));

let onExpired = () => {};
export const setOnExpired = (fn: () => void) => {
  onExpired = fn;
};

/**
 * Chaque onglet garde son propre compte. Sans cela, la secrétaire connectée dans un second onglet
 * remplaçait le médecin du premier, et ses clics partaient sous le mauvais nom (erreur 403).
 * Un nouvel onglet reprend le dernier compte ouvert. Vide dans l'onglet : déconnecté ici.
 */
export const token = {
  get: () => {
    const mine = sessionStorage.getItem(TOKEN_KEY);
    if (mine !== null) return mine || null;
    const last = localStorage.getItem(TOKEN_KEY);
    if (last) sessionStorage.setItem(TOKEN_KEY, last);
    return last;
  },
  set: (value: string) => {
    sessionStorage.setItem(TOKEN_KEY, value);
    localStorage.setItem(TOKEN_KEY, value);
  },
  clear: () => {
    if (localStorage.getItem(TOKEN_KEY) === sessionStorage.getItem(TOKEN_KEY))
      localStorage.removeItem(TOKEN_KEY);
    sessionStorage.setItem(TOKEN_KEY, '');
  },
};

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  binary = false,
): Promise<T> {
  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    useNetwork.setState((s) => ({ slow: s.slow + 1 }));
  }, SLOW_AFTER_MS);
  const auth = token.get();
  try {
    const response = await fetch(BASE + path, {
      method,
      headers: {
        ...(body !== undefined &&
          !(body instanceof FormData) && { 'Content-Type': 'application/json' }),
        ...(auth && { Authorization: `Bearer ${auth}` }),
      },
      body: body === undefined || body instanceof FormData ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 204) return undefined as T;
    if (binary && response.ok) return (await response.blob()) as T;
    const data = await response.json().catch(() => null);
    if (response.ok) return data as T;
    const error = (data as Schemas['ErrorOut'] | null)?.error;
    if (response.status === 401 && auth) onExpired();
    throw new ApiError(
      response.status,
      error?.code ?? 'SERVER_ERROR',
      error?.message ?? '',
      error?.fields ?? {},
    );
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, 'NETWORK', '');
  } finally {
    clearTimeout(timer);
    if (slow) useNetwork.setState((s) => ({ slow: s.slow - 1 }));
  }
}

const get = <T>(path: string) => request<T>('GET', path);
const post = <T>(path: string, body?: unknown) => request<T>('POST', path, body);
const put = <T>(path: string, body: unknown) => request<T>('PUT', path, body);
const remove = <T>(path: string) => request<T>('DELETE', path);
const blob = (path: string) => request<Blob>('GET', path, undefined, true);
const form = (file: File) => {
  const data = new FormData();
  data.append('file', file);
  return data;
};
const patch = <T>(path: string, body: unknown) => request<T>('PATCH', path, body);

export const api = {
  login: (body: Schemas['LoginIn']) => post<Session>('/auth/login', body),
  register: (body: Schemas['RegisterIn']) => post<Session>('/auth/register', body),
  registerDoctor: (body: Schemas['DoctorRegisterIn']) =>
    post<Session>('/auth/register/doctor', body),
  registerSecretary: (body: Schemas['SecretaryRegisterIn']) =>
    post<Session>('/auth/register/secretary', body),
  changePassword: (body: Schemas['PasswordIn']) => post<Session>('/auth/me/password', body),
  updatePractice: (body: Schemas['PracticeIn']) => put<User>('/auth/me/practice', body),
  me: () => get<User>('/auth/me'),
  updateMe: (body: Schemas['ProfileIn']) => patch<User>('/auth/me', body),
  photo: (userId: number) => blob(`/users/${userId}/photo`),
  setPhoto: (file: File) => put<User>('/auth/me/photo', form(file)),
  removePhoto: () => remove<User>('/auth/me/photo'),
  wilayas: () => get<Wilaya[]>('/wilayas'),
  communes: (wilaya: number) => get<Commune[]>(`/communes?wilaya=${wilaya}`),
  specialties: () => get<Specialty[]>('/specialties'),
  symptoms: (specialty: string) => get<Symptom[]>(`/symptoms?specialty=${specialty}`),

  doctors: () => get<Doctor[]>('/doctors'),
  agenda: (doctorId: number, body: Partial<Schemas['ReasonIn']> & { motif: Motif }) =>
    post<Agenda>(`/doctors/${doctorId}/agenda`, body),
  takeTicket: (body: Schemas['TicketIn']) => post<PatientTicket>('/tickets', body),
  myTickets: () => get<PatientTicket[]>('/tickets/mine'),
  myTicket: (id: number) => get<PatientTicket>(`/tickets/${id}`),
  onMyWay: (id: number) => post<PatientTicket>(`/tickets/${id}/on-my-way`),
  sharePosition: (id: number, place: Schemas['PositionIn']) =>
    put<PatientTicket>(`/tickets/${id}/position`, place),
  hidePosition: (id: number) => remove<PatientTicket>(`/tickets/${id}/position`),
  cancel: (id: number) => post<PatientTicket>(`/tickets/${id}/cancel`),
  answerExchange: (id: number, accept: boolean) =>
    post<PatientTicket>(`/exchanges/${id}/answer`, { accept }),
  addFile: (ticketId: number, file: File) =>
    post<TicketFile>(`/tickets/${ticketId}/files`, form(file)),
  removeFile: (ticketId: number, fileId: number) =>
    remove<void>(`/tickets/${ticketId}/files/${fileId}`),
  notifications: () => get<Notice[]>('/notifications'),
  readNotifications: (ids?: number[]) =>
    post<void>('/notifications/read', ids ? { ids } : undefined),

  staff: {
    doctors: () => get<StaffMember[]>('/staff/doctors'),
    days: () => get<Day[]>('/staff/days'),
    openDay: (body: Partial<Schemas['DayIn']> & { starts_at: string }) =>
      post<Day>('/staff/days', body),
    updateDay: (id: number, body: DayPatch) => patch<Queue>(`/staff/days/${id}`, body),
    closeDay: (id: number, force: boolean) => post<Queue>(`/staff/days/${id}/close`, { force }),
    week: (doctorId: number) => get<Week>(`/staff/doctors/${doctorId}/week`),
    setWeek: (doctorId: number, hours: Hours[]) =>
      put<Week>(`/staff/doctors/${doctorId}/week`, { hours }),
    askOpening: (doctorId: number, body: Schemas['OpeningIn']) =>
      post<Week>(`/staff/doctors/${doctorId}/openings`, body),
    answerOpening: (id: number, accept: boolean) => put<Week>(`/staff/openings/${id}`, { accept }),
    closeDate: (doctorId: number, day: string) =>
      post<Week>(`/staff/doctors/${doctorId}/closings`, { day, force: true }),
    forgetDate: (doctorId: number, day: string) =>
      remove<Week>(`/staff/doctors/${doctorId}/exceptions/${day}`),
    agenda: (doctorId: number, body: Partial<Schemas['ReasonIn']> & { motif: Motif }) =>
      post<Agenda>(`/staff/doctors/${doctorId}/agenda`, body),
    book: (doctorId: number, body: Partial<Schemas['BookingIn']> & { motif: Motif; at: string }) =>
      post<TicketDetail>(`/staff/doctors/${doctorId}/tickets`, body),
    queue: (id: number) => get<Queue>(`/staff/days/${id}/queue`),
    dayStats: (id: number) => get<DayStats>(`/staff/days/${id}/stats`),
    dayAdvice: (body: Partial<Schemas['DayAdviceIn']> & { starts_at: string }) =>
      post<DayAdvice>('/staff/day-advice', body),
    delay: (id: number, late: { minutes: number } | { arrives_at: string }) =>
      put<Queue>(`/staff/days/${id}/delay`, late),
    signal: (id: number, signal: DoctorSignal) =>
      post<Queue>(`/staff/days/${id}/signal`, { signal }),
    callNext: (id: number) => post<Queue>(`/staff/days/${id}/call-next`),
    addTicket: (id: number, body: Partial<Schemas['WalkInIn']> & { motif: Motif }) =>
      post<TicketDetail>(`/staff/days/${id}/tickets`, body),
    ticket: (id: number) => get<TicketDetail>(`/staff/tickets/${id}`),
    file: (ticketId: number, fileId: number) => blob(`/staff/tickets/${ticketId}/files/${fileId}`),
    /** QR code lu : arrivée notée et ticket vérifié. `ticket_id` : la personne attendue. */
    checkIn: (code: string, ticket_id: number | null) =>
      post<TicketDetail>('/staff/tickets/check-in', { code, ticket_id }),
    identity: (id: number, birth_date: string | null) =>
      post<TicketDetail>(`/staff/tickets/${id}/identity`, { birth_date }),
    move: (id: number, to: 'EN_CONSULTATION' | 'TERMINE' | 'ABSENT', excused = false) =>
      post<Queue>(`/staff/tickets/${id}/transitions`, { to, excused }),
    arrival: (id: number, arrived: boolean) =>
      put<Queue>(`/staff/tickets/${id}/arrival`, { arrived }),
    urgency: (id: number, decision: UrgencyDecision) =>
      put<Queue>(`/staff/tickets/${id}/urgency`, { decision }),
    recordAnswer: (id: number, accept: boolean) => put<Queue>(`/staff/exchanges/${id}`, { accept }),
    duration: (id: number, duration_minutes: number) =>
      put<Queue>(`/staff/tickets/${id}/duration`, { duration_minutes }),
    reissue: (id: number) => post<Queue>(`/staff/tickets/${id}/reissue`),
    patients: (search: string, offset = 0) =>
      get<PatientRow[]>(
        `/staff/patients?${new URLSearchParams({ search, offset: String(offset) })}`,
      ),
    patient: (id: number) => get<PatientRecord>(`/staff/patients/${id}`),
    stats: (days: number) => get<PracticeStats>(`/staff/stats?days=${days}`),
    directory: (search: string) =>
      get<DirectoryDoctor[]>(`/staff/directory?${new URLSearchParams({ search })}`),
    links: () => get<TeamLink[]>('/staff/links'),
    askLink: (doctor_id: number) => post<TeamLink[]>('/staff/links', { doctor_id }),
    answerLink: (id: number, accept: boolean) => put<TeamLink[]>(`/staff/links/${id}`, { accept }),
    removeLink: (id: number) => remove<TeamLink[]>(`/staff/links/${id}`),
    message: (text: string, doctor_id?: number) =>
      post<void>('/staff/messages', { text, doctor_id: doctor_id ?? null }),
  },
};
