// Les notifications du cabinet : la cloche, les derniers messages, et la page complète.
import { BellIcon, PaperPlaneRightIcon, TrayIcon } from '@phosphor-icons/react';
import { createContext, useContext, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { api, type Notice, type TeamLink } from '../api/client';
import { useSession } from '../auth/session';
import { todayAt } from '../lib/time';
import { useAction } from '../lib/useAction';
import { useAlerts } from '../lib/useAlerts';
import { usePoll } from '../lib/usePoll';
import { NoticeCenter, NoticeRow } from '../notices/NoticeCenter';
import { Button, cx, Input, LINK_BUTTON, Message } from '../ui';
import { OpeningAnswer, openingsOf, useWeek } from './WeekPage';
import { PhoneLink } from '../ui/PhoneLink';

interface Inbox {
  /** Absent tant que la première lecture n'est pas revenue. */
  loaded?: Notice[];
  notices: Notice[];
  unread: number;
  refresh: () => Promise<void>;
}
export const InboxContext = createContext<Inbox>({
  notices: [],
  unread: 0,
  refresh: async () => {},
});
export const useInbox = () => useContext(InboxContext);

/** Lu une seule fois pour tout l'espace : la cloche, le panneau et le son disent la même chose. */
export function useStaffInbox(): Inbox {
  const id = useSession((s) => s.user?.id);
  const { data, refresh } = usePoll(api.notifications, 5000, id);
  useAlerts(data);
  const notices = data ?? [];
  return { loaded: data, notices, unread: notices.filter((n) => !n.read_at).length, refresh };
}

/** Les derniers messages, à côté du travail. Un patient du jour ouvre tout de suite sa fiche. */
export function NoticeList(props: { onTicket?: (id: number) => void; onLeave?: () => void }) {
  const { t } = useTranslation();
  const { notices, refresh } = useInbox();
  const { onTicket, onLeave } = props;
  const today = new Date(todayAt('00:00'));
  if (!notices.length) return <p className="py-6 text-ink-2">{t('desk.noNotice')}</p>;
  return (
    <>
      <ul className="-mx-2 space-y-0.5">
        {notices.slice(0, 6).map((n) => {
          const direct = onTicket && n.ticket_id && new Date(n.created_at) >= today;
          return (
            <NoticeRow
              key={n.id}
              notice={n}
              dated
              to={direct ? undefined : `/notifications/${n.id}`}
              onClick={() => {
                onLeave?.();
                if (!direct) return;
                onTicket(n.ticket_id!);
                if (!n.read_at) void api.readNotifications([n.id]).then(refresh, () => {});
              }}
            />
          );
        })}
      </ul>
      <Link
        to="/notifications"
        onClick={onLeave}
        className="glass mt-3 flex min-h-12 items-center justify-center gap-2 rounded-button px-4 font-medium text-brand-ink active:scale-[0.98]"
      >
        <TrayIcon size={22} aria-hidden />
        {t('inbox.seeAll')}
      </Link>
    </>
  );
}

/** La page des notifications du cabinet. On y répond sans aller ailleurs. */
export function NoticePage({ onTicket }: { onTicket?: (id: number) => void }) {
  const { t } = useTranslation();
  const { notices, refresh } = useInbox();
  const doctor = useSession((s) => s.user?.role === 'MEDECIN');
  const openId = Number(useParams().noticeId) || null;
  const links = usePoll(api.staff.links, 10_000, 'links');
  const me = useSession((s) => s.user?.id ?? null);
  const week = useWeek(doctor ? me : null);
  const { run, busy, error } = useAction();

  const same = (n: Notice, x: TeamLink) =>
    n.payload.link_id ? x.id === n.payload.link_id : x.person.full_name === n.payload.name;
  const request = (n: Notice) =>
    n.kind === 'LIEN_DEMANDE' && doctor
      ? links.data?.find((x) => x.status === 'EN_ATTENTE' && same(n, x))
      : undefined;

  const opening = (n: Notice) =>
    n.kind === 'OUVERTURE_DEMANDE'
      ? openingsOf(week.data ?? undefined).find((d) => d.request?.id === n.payload.opening_id)
      : undefined;

  const answer = (link: TeamLink, accept: boolean) =>
    run(String(accept), async () => links.replace(await api.staff.answerLink(link.id, accept)));

  const actions = (n: Notice): ReactNode => {
    const asked = opening(n);
    if (asked) return <OpeningAnswer day={asked} onAnswered={week.replace} />;
    if (n.kind.startsWith('OUVERTURE'))
      return (
        <Link to={doctor ? '/cabinet' : '/semaine'} className={LINK_BUTTON}>
          {t('inbox.toWeek')}
        </Link>
      );
    const link = request(n);
    if (link)
      return (
        <>
          <p className="mb-4">{t('team.askedYou')}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button busy={busy === 'true'} onClick={() => void answer(link, true)}>
              {t('team.accept')}
            </Button>
            <Button
              look="secondary"
              busy={busy === 'false'}
              onClick={() => void answer(link, false)}
            >
              {t('team.refuse')}
            </Button>
            <PhoneLink owner="secretary" phone={link.person.phone} name={link.person.full_name} />
          </div>
          {error && <Message tone="error">{error}</Message>}
        </>
      );
    if (n.kind === 'CABINET_MESSAGE') {
      const from = links.data?.find(
        (x) =>
          x.status === 'ACCEPTE' &&
          (n.payload.from_id
            ? x.person.id === n.payload.from_id
            : x.person.full_name === n.payload.name),
      );
      return (
        from && (
          <SendMessage
            key={n.id}
            doctorId={doctor ? undefined : from.person.id}
            label={t('inbox.reply', { name: from.person.full_name })}
          />
        )
      );
    }
    if (n.kind.startsWith('LIEN'))
      return (
        <Link to={doctor ? '/cabinet' : '/equipe'} className={LINK_BUTTON}>
          {t(doctor ? 'inbox.toPractice' : 'inbox.toTeam')}
        </Link>
      );
    if (!n.ticket_id || new Date(n.created_at) < new Date(todayAt('00:00'))) return null;
    return onTicket ? (
      <Button size="large" onClick={() => onTicket(n.ticket_id!)}>
        {t('inbox.toTicket')}
      </Button>
    ) : (
      <Link to="/suivi" className={LINK_BUTTON}>
        {t('inbox.toDay')}
      </Link>
    );
  };
  return (
    <>
      <h1 className="mb-4 text-2xl">{t('desk.notices')}</h1>
      <NoticeCenter
        split
        base="/notifications"
        notices={notices}
        refresh={refresh}
        openId={openId}
        isPending={(n) => Boolean(request(n) ?? opening(n))}
        actions={actions}
      />
    </>
  );
}

/** Un mot rapide entre le médecin et sa secrétaire, sans quitter l'écran. */
export function SendMessage({ doctorId, label }: { doctorId?: number; label: string }) {
  const { t } = useTranslation();
  const { run, busy, error } = useAction();
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (await run('send', () => api.staff.message(text.trim(), doctorId))) {
      setText('');
      setSent(true);
    }
  };
  return (
    <form onSubmit={submit}>
      <div className="flex gap-2">
        <Input
          dir="auto"
          maxLength={200}
          aria-label={label}
          placeholder={label}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSent(false);
          }}
        />
        <Button
          type="submit"
          icon={PaperPlaneRightIcon}
          aria-label={t('desk.send')}
          title={t('desk.send')}
          busy={busy === 'send'}
          disabled={!text.trim()}
        />
      </div>
      {sent && <p className="mt-1 text-sm">{t('desk.sent')}</p>}
      {error && <Message tone="error">{error}</Message>}
    </form>
  );
}

/** La cloche : le nombre de messages non lus, et la liste quand on appuie. */
export function Bell({ light, onTicket }: { light?: boolean; onTicket?: (id: number) => void }) {
  const { t } = useTranslation();
  const { unread } = useInbox();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={t('desk.bell', { count: unread })}
        onClick={() => setOpen(!open)}
        className={cx(
          'relative grid size-11 place-items-center rounded-control',
          light ? 'text-on-night hover:bg-night-2' : 'bg-sheet hover:bg-tint',
        )}
      >
        <BellIcon size={24} weight={unread ? 'fill' : 'regular'} aria-hidden />
        {unread > 0 && (
          <span className="absolute end-0.5 top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-mint px-1 text-sm font-medium text-on-mint">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <section
          aria-label={t('desk.notices')}
          className="absolute end-0 top-full z-30 mt-2 max-h-[75dvh] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-sheet bg-sheet p-4 text-ink shadow-float"
        >
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg">{t('desk.notices')}</h2>
            <Button look="quiet" size="compact" onClick={() => setOpen(false)}>
              {t('common.close')}
            </Button>
          </div>
          <NoticeList onTicket={onTicket} onLeave={() => setOpen(false)} />
        </section>
      )}
    </div>
  );
}
