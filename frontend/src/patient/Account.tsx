import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { ProfilePage } from '../account/ProfilePage';
import { api, type Notice, type PatientTicket } from '../api/client';
import { clock, longDate, noon, shortDate } from '../lib/time';
import { useErrorText } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';
import { NoticeCenter } from '../notices/NoticeCenter';
import { cx, Empty, LINK_BUTTON, Loading, LoadError } from '../ui';
import { stateKey, stateTone } from '../ui/tones';
import { isOpen } from './Ticket';

/** Le haut des pages du patient : un titre, une phrase. */
function Head(props: { title: string; text: string }) {
  return (
    <header className="mt-2 mb-4">
      <h1 className="text-2xl">{props.title}</h1>
      <p className="text-lg text-ink-2">{props.text}</p>
    </header>
  );
}

function TicketRows({ tickets }: { tickets: PatientTicket[] }) {
  const { t } = useTranslation();
  return (
    <ul className="space-y-2">
      {tickets.map((x) => (
        <li key={x.id} data-tone={stateTone(x)}>
          <Link
            to={`/tickets/${x.id}`}
            className="flex gap-3 rounded-sheet border-s-8 border-tone bg-tone-soft px-4 py-3 hover:outline-2 hover:outline-tone"
          >
            <span className="flex-1">
              <span className="block text-lg font-medium">
                <bdi>{longDate(noon(x.day))}</bdi>
                {isOpen(x) && (
                  <>
                    {t('common.sep')}
                    <time className="ltr tabular">{clock(x.planned_at)}</time>
                  </>
                )}
              </span>
              <span className="block">
                {x.doctor_name}
                {t('common.sep')}
                {t(`motif.${x.motif}`)}
              </span>
              {x.urgency === 'REFUSEE' && (
                <span className="extra block text-sm">{t('staff.urgentRefused')}</span>
              )}
            </span>
            <span className="self-start rounded-chip bg-tone px-2 py-0.5 text-sm font-medium text-on-tone">
              {t(stateKey(x))}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function HistoryPage() {
  const { t } = useTranslation();
  const text = useErrorText();
  const { data, error, refresh } = usePoll(api.myTickets, 60_000, 'mine');
  if (!data) return error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />;
  const open = data.filter(isOpen).sort((a, b) => a.planned_at.localeCompare(b.planned_at));
  const past = data.filter((x) => !isOpen(x)).sort((a, b) => b.day.localeCompare(a.day));
  return (
    <>
      <Head title={t('patient.historyTitle')} text={t('patient.historyLead')} />
      {open.length > 0 && (
        <section className="mb-5">
          <h2 className="mb-2 text-lg">{t('patient.allTickets', { count: open.length })}</h2>
          <TicketRows tickets={open} />
        </section>
      )}
      {past.length === 0 && (
        <Empty title={t('patient.historyEmpty')} help={t('patient.historyEmptyHelp')} />
      )}
      <TicketRows tickets={past} />
      <Link to="/medecins" className={cx(LINK_BUTTON, 'mt-4 w-full')}>
        {t('patient.take')}
      </Link>
    </>
  );
}

export function MessagesPage(props: {
  messages: ReturnType<typeof usePoll<Notice[]>>;
  tickets: PatientTicket[] | undefined;
}) {
  const { t } = useTranslation();
  const text = useErrorText();
  const openId = Number(useParams().noticeId) || null;
  const { data, error, refresh } = props.messages;
  const isPending = (n: Notice) =>
    /^(ECHANGE|URGENCE)_DEMANDE$/.test(n.kind) &&
    props.tickets?.find((x) => x.id === n.ticket_id)?.exchange?.role === 'CEDER';

  if (!data) return error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />;
  return (
    <>
      {!openId && <Head title={t('patient.messagesTitle')} text={t('patient.messagesLead')} />}
      <NoticeCenter
        base="/messages"
        notices={data}
        refresh={refresh}
        openId={openId}
        isPending={isPending}
        actions={(n) =>
          n.ticket_id && (
            <>
              {/_DEMANDE$/.test(n.kind) && !isPending(n) && props.tickets && (
                <p className="mb-4 text-ink-2">{t('inbox.over')}</p>
              )}
              <Link to={`/tickets/${n.ticket_id}`} className={cx(LINK_BUTTON, 'w-full')}>
                {t(isPending(n) ? 'inbox.answerOnTicket' : 'inbox.toMyTicket')}
              </Link>
            </>
          )
        }
      />
    </>
  );
}

/** Le profil du patient, avec ce qu'il a déjà fait et les médecins qui le suivent. */
export function PatientProfile() {
  const { t } = useTranslation();
  const { data } = usePoll(api.myTickets, 60_000, 'mine');
  const seen = data?.filter((x) => x.state === 'TERMINE') ?? [];
  // Du plus ancien au plus récent : il reste la dernière visite chez chaque médecin.
  const doctors = [
    ...new Map(
      data?.toSorted((a, b) => a.day.localeCompare(b.day)).map((x) => [x.doctor_name, x]),
    ).values(),
  ].sort((a, b) => b.day.localeCompare(a.day));
  return (
    <ProfilePage
      numbers={
        data && [
          [t('profile.tickets', { count: data.length }), data.length],
          [t('profile.visits', { count: seen.length }), seen.length],
          [t('profile.doctors', { count: doctors.length }), doctors.length],
        ]
      }
    >
      {doctors.length > 0 && (
        <section className="extra rounded-sheet bg-sheet p-5">
          <h2 className="mb-1 text-lg">{t('profile.yourDoctors')}</h2>
          <ul>
            {doctors.slice(0, 4).map((x) => (
              <li key={x.doctor_name}>
                <Link
                  to={`/medecins?q=${encodeURIComponent(x.doctor_name.replace(/^Dr /, ''))}`}
                  className="flex min-h-14 items-center justify-between gap-3 border-t border-line hover:underline"
                >
                  <span>
                    <span className="block font-medium">{x.doctor_name}</span>
                    <span className="block text-sm text-ink-2">{x.practice.name}</span>
                  </span>
                  <time className="text-sm text-ink-2">{shortDate(noon(x.day))}</time>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </ProfilePage>
  );
}
