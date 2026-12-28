import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, type StaffTicket } from '../api/client';
import { symptomName } from '../i18n';
import { fullDate } from '../lib/time';
import { usePoll } from '../lib/usePoll';
import { Complaint, PANEL } from '../staff/parts';
import { SeverityScore } from '../staff/Scores';
import { PatientFiles } from '../staff/PatientFiles';
import { cx, Dialog } from '../ui';
import { stateKey, stateTone } from '../ui/tones';

/** Ce que le patient a écrit, ses documents, et ses dernières visites chez vous. */
export function Notes({ ticket }: { ticket: StaffTicket }) {
  const { t } = useTranslation();
  const loadTicket = useCallback(() => api.staff.ticket(ticket.id), [ticket.id]);
  const detail = usePoll(loadTicket, 15_000, ticket.id);
  const { patient_id } = ticket;
  const loadRecord = useCallback(
    async () => (patient_id ? api.staff.patient(patient_id) : null),
    [patient_id],
  );
  const { data: record } = usePoll(loadRecord, 60_000, patient_id);
  const past = record?.visits.filter((v) => v.ticket_id !== ticket.id) ?? [];
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <section className={cx(PANEL, 'space-y-4 p-6')}>
        <div>
          <h2 className="mb-1 text-lg">{t('staff.words')}</h2>
          {ticket.symptoms.length > 0 || ticket.description ? (
            <div className="text-lg">
              <Complaint ticket={ticket} />
            </div>
          ) : (
            <p className="text-ink-2">{t('doc.noWords')}</p>
          )}
        </div>
        {ticket.severity && <SeverityScore ticket={ticket} severity={ticket.severity} />}
        <PatientFiles ticketId={ticket.id} files={detail.data?.files ?? []} />
      </section>
      <section className={cx(PANEL, 'p-6')}>
        <h2 className="mb-2 text-lg">{t('doc.before')}</h2>
        {!patient_id && <p className="text-ink-2">{t('staff.noAccount')}</p>}
        {record && past.length === 0 && <p className="text-ink-2">{t('doc.firstTime')}</p>}
        <ul>
          {past.slice(0, 3).map((v) => (
            <li key={v.ticket_id} data-tone={stateTone(v)} className="border-t border-line py-2">
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium">{fullDate(v.created_at)}</span>
                {t(`motif.${v.motif}`)}
                <span className="text-sm font-medium text-tone-ink">{t(stateKey(v))}</span>
              </p>
              {v.symptoms.length > 0 && (
                <p className="truncate">{v.symptoms.map(symptomName).join(t('common.sep'))}</p>
              )}
              {v.description && (
                <p dir="auto" className="truncate text-ink-2">
                  {v.description}
                </p>
              )}
            </li>
          ))}
        </ul>
        {record && (
          <Link
            to={`/patients/${record.id}`}
            className="inline-flex min-h-11 items-center font-medium text-brand-ink underline"
          >
            {t('staff.openRecord')}
          </Link>
        )}
      </section>
    </div>
  );
}

/** Le nom d'un patient : le toucher ouvre ce qu'il a écrit et ses documents, avant son tour. */
export function OpenNotes({ ticket, className }: { ticket: StaffTicket; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          'min-h-6 text-start font-medium underline-offset-4 hover:underline',
          className,
        )}
      >
        <span className="tabular opacity-80">{ticket.number}</span> {ticket.patient_name}
      </button>
      {open && (
        <Dialog huge title={ticket.patient_name} onClose={() => setOpen(false)}>
          <Notes ticket={ticket} />
        </Dialog>
      )}
    </>
  );
}
