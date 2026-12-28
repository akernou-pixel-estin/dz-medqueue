// Le centre de notifications, le même pour les trois rôles : une liste, puis une page par message.
// Ouvrir un message le marque comme lu, lui seul. Ce qui attend une réponse reste en haut.
import {
  ArrowLeftIcon,
  ArrowsOutIcon,
  BellIcon,
  BellRingingIcon,
  CalendarCheckIcon,
  CalendarPlusIcon,
  CalendarXIcon,
  CaretDownIcon,
  CaretUpIcon,
  ChatTextIcon,
  CheckCircleIcon,
  ChecksIcon,
  ClockClockwiseIcon,
  ClockCountdownIcon,
  FlagIcon,
  HandshakeIcon,
  MegaphoneIcon,
  PersonSimpleWalkIcon,
  SwapIcon,
  TicketIcon,
  XCircleIcon,
  XIcon,
  type Icon,
} from '@phosphor-icons/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router';
import { api, type Notice } from '../api/client';
import { noticeBody, noticeDir, noticeTimes, noticeTitle, noticeTone } from '../lib/notices';
import { clock, fullDate, shortDate } from '../lib/time';
import { Button, cx, Empty } from '../ui';

const ICONS: Partial<Record<Notice['kind'], Icon>> = {
  TICKET_CREE: TicketIcon,
  HEURE_MODIFIEE: ClockClockwiseIcon,
  MEDECIN_EN_RETARD: ClockCountdownIcon,
  APPELE: MegaphoneIcon,
  URGENCE_VALIDEE: CheckCircleIcon,
  URGENCE_REFUSEE: XCircleIcon,
  URGENCE_DEMANDE: FlagIcon,
  URGENCE_DEVANT: FlagIcon,
  URGENCE_CEDE: HandshakeIcon,
  URGENCE_AVANCE: HandshakeIcon,
  ABSENT: XCircleIcon,
  ECHANGE_DEMANDE: SwapIcon,
  ECHANGE_POSSIBLE: SwapIcon,
  ECHANGE_CEDE: SwapIcon,
  ECHANGE_OBTENU: SwapIcon,
  ECHANGE_SANS_SUITE: SwapIcon,
  JOURNEE_CLOTUREE: CalendarXIcon,
  JOURNEE_ROUVERTE: CalendarCheckIcon,
  CABINET_URGENCE: FlagIcon,
  CABINET_ACCORD: CheckCircleIcon,
  CABINET_REFUS: XCircleIcon,
  CABINET_ECHANGE: SwapIcon,
  CABINET_ANNULE: XCircleIcon,
  CABINET_EN_ROUTE: PersonSimpleWalkIcon,
  CABINET_RETARD: ClockCountdownIcon,
  CABINET_SIGNAL: BellRingingIcon,
  CABINET_MESSAGE: ChatTextIcon,
  CABINET_JOURNEE: CalendarCheckIcon,
  LIEN_DEMANDE: HandshakeIcon,
  LIEN_ACCEPTE: HandshakeIcon,
  LIEN_REFUSE: HandshakeIcon,
  OUVERTURE_DEMANDE: CalendarPlusIcon,
  OUVERTURE_ACCEPTEE: CalendarCheckIcon,
  OUVERTURE_REFUSEE: CalendarXIcon,
};

export function NoticeIcon({ kind, big }: { kind: Notice['kind']; big?: boolean }) {
  const Shape = ICONS[kind] ?? BellIcon;
  return (
    <span
      className={cx(
        'grid shrink-0 place-items-center bg-tone text-on-tone',
        big ? 'size-16 rounded-[22px]' : 'size-11 rounded-[15px]',
      )}
    >
      <Shape size={big ? 34 : 24} weight="fill" aria-hidden />
    </span>
  );
}

/** Une ligne de la liste : qui ou quoi en gras, le début du message, l'heure au bout. */
export function NoticeRow(props: {
  notice: Notice;
  to?: string;
  onClick?: () => void;
  active?: boolean;
  /** On attend une réponse de la personne connectée. */
  pending?: boolean;
  /** Le jour n'est pas déjà écrit au-dessus. */
  dated?: boolean;
}) {
  const { t } = useTranslation();
  const { notice: n, to, onClick, active, pending, dated } = props;
  const fresh = !n.read_at;
  const body = (
    <>
      <NoticeIcon kind={n.kind} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cx('min-w-0 flex-1 truncate', fresh && 'font-medium')}>
            {noticeTitle(t, n)}
          </span>
          <time dateTime={n.created_at} className="ltr tabular shrink-0 text-sm text-ink-2">
            {dated && shortDate(n.created_at) !== shortDate(new Date().toISOString())
              ? shortDate(n.created_at)
              : clock(n.created_at)}
          </time>
        </span>
        <span className="mt-0.5 flex items-start gap-2">
          <span dir={noticeDir(n)} className="line-clamp-2 min-w-0 flex-1 break-words text-ink-2">
            {noticeBody(t, n)}
          </span>
          {fresh && (
            <span className="mt-1.5 size-2.5 shrink-0 rounded-full bg-mint">
              <span className="sr-only">{t('patient.new')}</span>
            </span>
          )}
        </span>
        {pending && (
          <span className="mt-1.5 inline-block rounded-chip bg-tone px-2 py-0.5 text-sm font-medium text-on-tone">
            {t('inbox.answer')}
          </span>
        )}
      </span>
    </>
  );
  const look = cx(
    'flex w-full gap-3 rounded-control p-3 text-start transition-colors',
    active ? 'bg-tone-soft' : 'hover:bg-tint',
  );
  return (
    <li data-tone={noticeTone(n.kind)}>
      {to ? (
        <Link to={to} onClick={onClick} aria-current={active || undefined} className={look}>
          {body}
        </Link>
      ) : (
        <button type="button" onClick={onClick} className={look}>
          {body}
        </button>
      )}
    </li>
  );
}

const dayName = (iso: string) => {
  const day = shortDate(iso);
  if (day === shortDate(new Date().toISOString())) return 'inbox.today';
  if (day === shortDate(new Date(Date.now() - 86_400_000).toISOString())) return 'inbox.yesterday';
  return null;
};

/** Tout l'écran pour un seul message. `<dialog>` gère Échap et le retour du focus. */
function FullScreen({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={t('inbox.full')}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-0 size-full max-h-none max-w-none bg-sheet p-6 text-ink"
    >
      <div className="flex justify-end">
        <Button look="secondary" icon={XIcon} onClick={onClose}>
          {t('inbox.leaveFull')}
        </Button>
      </div>
      <div className="mx-auto max-w-3xl py-[8dvh]">{children}</div>
    </dialog>
  );
}

/** Le message lui-même : son titre, ses mots en grand, ce qui change, et quoi faire. */
function Reading({
  notice: n,
  big,
  alone,
  children,
}: {
  notice: Notice;
  big?: boolean;
  alone?: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const times = noticeTimes(n);
  const Title = alone ? 'h1' : 'h2'; // seule sur l'écran, elle en est le titre
  return (
    <article data-tone={noticeTone(n.kind)}>
      <header className="flex items-start gap-4">
        <NoticeIcon kind={n.kind} big />
        <div className="min-w-0">
          <Title className={cx('text-balance break-words', big ? 'text-3xl' : 'text-2xl')}>
            {noticeTitle(t, n)}
          </Title>
          <time dateTime={n.created_at} className="block text-ink-2 first-letter:uppercase">
            {fullDate(n.created_at)}
            {t('common.sep')}
            <span className="ltr">{clock(n.created_at)}</span>
          </time>
        </div>
      </header>
      <p
        dir={noticeDir(n)}
        className={cx('mt-6 max-w-prose break-words', big ? 'text-2xl' : 'text-xl')}
      >
        {noticeBody(t, n)}
      </p>
      {times && (
        <dl className="mt-6 flex w-fit flex-wrap gap-x-10 gap-y-3 rounded-sheet bg-tone-soft px-5 py-4">
          {times.old && (
            <div>
              <dt className="text-ink-2">{t('inbox.before')}</dt>
              <dd className="ltr tabular text-2xl text-ink-2 line-through decoration-2">
                {times.old}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-tone-ink">{t('inbox.now')}</dt>
            <dd className="ltr tabular text-2xl font-medium text-tone-ink">{times.now}</dd>
          </div>
        </dl>
      )}
      {children && <div className="mt-7 max-w-prose">{children}</div>}
    </article>
  );
}

interface CenterProps {
  notices: Notice[];
  refresh: () => Promise<void>;
  /** Adresse de la liste ; un message s'ouvre à `base/id`. */
  base: string;
  openId: number | null;
  /** Une réponse est encore attendue pour ce message. */
  isPending: (n: Notice) => boolean;
  actions: (n: Notice) => ReactNode;
  /** Sur ordinateur, la liste et le message côte à côte. */
  split?: boolean;
}

export function NoticeCenter(props: CenterProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { notices, refresh, base, openId, isPending, actions, split } = props;
  const [onlyNew, setOnlyNew] = useState(false);
  const [full, setFull] = useState(false);
  const at = notices.findIndex((n) => n.id === openId);
  const open = notices[at];
  const fresh = open && !open.read_at;
  const unread = notices.filter((n) => !n.read_at).length;

  useEffect(() => {
    if (fresh) void api.readNotifications([open.id]).then(refresh, () => {});
  }, [fresh, open?.id, refresh]);

  const pending = notices.filter(isPending);
  const shown = notices.filter(
    (n) => !pending.includes(n) && (!onlyNew || !n.read_at || n.id === openId),
  );
  const groups = new Map<string, Notice[]>();
  if (pending.length) groups.set(t('inbox.waiting'), pending);
  for (const n of shown) {
    const name = dayName(n.created_at);
    const title = name ? t(name) : fullDate(n.created_at);
    groups.set(title, [...(groups.get(title) ?? []), n]);
  }

  const list = (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label={t('inbox.filter')}
          className="relative grid grid-cols-2 rounded-full bg-tint p-1"
        >
          <span
            className="slide absolute inset-y-1 w-[calc(50%-0.25rem)] rounded-full bg-night"
            style={{ insetInlineStart: onlyNew ? '50%' : '0.25rem' }}
            aria-hidden
          />
          {[false, true].map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={onlyNew === value}
              onClick={() => setOnlyNew(value)}
              className={cx(
                'relative min-h-11 rounded-full px-4 font-medium whitespace-nowrap transition-colors',
                onlyNew === value ? 'text-on-night' : 'text-ink',
              )}
            >
              {value ? t('inbox.unread', { count: unread }) : t('inbox.all')}
            </button>
          ))}
        </div>
        {unread > 0 && (
          <Button
            look="quiet"
            icon={ChecksIcon}
            onClick={() => void api.readNotifications().then(refresh, () => {})}
          >
            {t('inbox.readAll')}
          </Button>
        )}
      </div>
      {groups.size === 0 && (
        <Empty
          title={t(onlyNew ? 'inbox.upToDate' : 'inbox.empty')}
          help={t(onlyNew ? 'inbox.upToDateHelp' : 'inbox.emptyHelp')}
        />
      )}
      {[...groups].map(([title, items]) => (
        <section key={title} className="mt-5">
          <h2 className="mb-1.5 px-3 text-base font-medium text-ink-2 first-letter:uppercase">
            {title}
          </h2>
          <ul className="space-y-1 rounded-sheet bg-sheet p-1.5">
            {items.map((n) => (
              <NoticeRow
                key={n.id}
                notice={n}
                to={`${base}/${n.id}`}
                active={n.id === openId}
                pending={pending.includes(n)}
                dated={pending.includes(n)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );

  const step = (move: number, label: string, Shape: Icon) => (
    <button
      type="button"
      disabled={!notices[at + move]}
      aria-label={label}
      title={label}
      onClick={() => void navigate(`${base}/${notices[at + move]!.id}`, { replace: true })}
      className="grid size-11 place-items-center rounded-full hover:bg-tint disabled:opacity-35"
    >
      <Shape size={22} aria-hidden />
    </button>
  );
  const page = open && (
    <div className="rounded-sheet bg-sheet max-lg:min-h-[calc(100dvh-10.5rem)] lg:sticky lg:top-5">
      <div className="flex items-center gap-1 px-3 pt-3">
        <Link
          to={base}
          className={cx(
            'inline-flex min-h-11 items-center gap-2 rounded-full px-3 font-medium text-brand-ink hover:bg-tint',
            split && 'lg:hidden',
          )}
        >
          <ArrowLeftIcon size={22} className="rtl:-scale-x-100" aria-hidden />
          {t('inbox.back')}
        </Link>
        <span className="ms-auto" />
        {split && (
          <Button
            look="quiet"
            size="compact"
            icon={ArrowsOutIcon}
            className="max-lg:hidden"
            onClick={() => setFull(true)}
          >
            {t('inbox.full')}
          </Button>
        )}
        {step(-1, t('inbox.newer'), CaretUpIcon)}
        {step(1, t('inbox.older'), CaretDownIcon)}
      </div>
      <div key={open.id} className="arrive px-5 pt-4 pb-7 sm:px-8 sm:pb-9">
        <Reading notice={open} alone={!split}>
          {!full && actions(open)}
        </Reading>
      </div>
      {full && (
        <FullScreen onClose={() => setFull(false)}>
          <Reading notice={open} big>
            {actions(open)}
          </Reading>
        </FullScreen>
      )}
    </div>
  );

  if (!split) return page ?? list;
  return (
    <div className="grid gap-5 lg:grid-cols-[25rem_minmax(0,1fr)] xl:grid-cols-[28rem_minmax(0,1fr)]">
      <div className={cx(open && 'max-lg:hidden')}>{list}</div>
      {page ?? (
        <div className="hidden min-h-80 place-content-center justify-items-center gap-3 rounded-sheet border-2 border-dashed border-line p-8 text-center text-ink-2 lg:grid">
          <BellIcon size={40} aria-hidden />
          <p className="text-lg">{t('inbox.choose')}</p>
        </div>
      )}
    </div>
  );
}

/** Ce qui vient d'arriver, dit une fois, sans bloquer l'écran. */
export function Toast({ notices, base }: { notices: Notice[] | undefined; base: string }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [seen, setSeen] = useState<number | null>(null);
  const newest = notices?.[0]?.id ?? 0;
  // À la première lecture, rien n'est nouveau.
  if (notices && seen === null) setSeen(newest);
  const fresh = seen !== null && newest > seen ? notices![0]! : null;
  const quiet = pathname.startsWith(base);
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setSeen(fresh.id), quiet ? 0 : 7000);
    return () => clearTimeout(timer);
  }, [fresh, quiet]);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-3 top-3 z-40 flex justify-center sm:justify-end lg:top-20"
    >
      {fresh && !quiet && (
        <div
          key={fresh.id}
          data-tone={noticeTone(fresh.kind)}
          className="glass arrive pointer-events-auto flex w-full max-w-sm items-center gap-1 rounded-[22px] p-2"
        >
          <Link
            to={`${base}/${fresh.id}`}
            onClick={() => setSeen(fresh.id)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl p-1 text-ink"
          >
            <NoticeIcon kind={fresh.kind} />
            <span className="min-w-0">
              <span className="block truncate font-medium">{noticeTitle(t, fresh)}</span>
              <span dir={noticeDir(fresh)} className="line-clamp-2 text-sm">
                {noticeBody(t, fresh)}
              </span>
            </span>
          </Link>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={() => setSeen(fresh.id)}
            className="grid size-11 shrink-0 place-items-center rounded-full text-ink hover:bg-tint"
          >
            <XIcon size={18} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
