import {
  BellIcon,
  ClockCounterClockwiseIcon,
  TicketIcon,
  UserIcon,
  type Icon,
} from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import { EditProfilePage } from '../account/ProfilePage';
import { SettingsPage } from '../account/SettingsPage';
import { api } from '../api/client';
import { useSession } from '../auth/session';
import { useLivePosition } from '../lib/livePosition';
import { usePrefs } from '../lib/prefs';
import { useAlerts } from '../lib/useAlerts';
import { usePoll } from '../lib/usePoll';
import { Toast } from '../notices/NoticeCenter';
import { cx, Logo } from '../ui';
import { HistoryPage, MessagesPage, PatientProfile } from './Account';
import { ChooseDoctor } from './ChooseDoctor';
import { TakeTicket } from './TakeTicket';
import { QueueDock } from './Dock';
import { HomePage, isOpen, TicketPage } from './Ticket';

interface TabItem {
  to: string;
  icon: Icon;
  label: string;
  badge?: number;
}

/** Le menu flotte au-dessus de la page, dans une bulle de verre. La pastille suit la page ouverte. */
function FloatingNav({ items }: { items: TabItem[] }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  // L'accueil et la recherche sont deux temps du même geste : prendre un ticket.
  const home = /^\/($|medecins|tickets)/.test(pathname);
  const at = items.findIndex(({ to }) => (to === '/' ? home : pathname.startsWith(to)));
  return (
    <nav
      aria-label={t('common.nav')}
      className="glass relative mx-auto grid w-full max-w-sm grid-cols-4 rounded-full p-1.5"
    >
      {at >= 0 && (
        <span
          className="slide glossy absolute! inset-y-1.5 w-[calc((100%-0.75rem)/4)] rounded-full bg-brand"
          style={{ insetInlineStart: `calc(0.375rem + ${at} * (100% - 0.75rem) / 4)` }}
          aria-hidden
        />
      )}
      {items.map(({ to, icon: Shape, label, badge }, i) => (
        <NavLink
          key={to}
          to={to}
          end
          className={cx(
            'relative flex min-h-13 flex-col items-center justify-center rounded-full text-sm transition-[color,scale] duration-300 active:scale-95',
            i === at ? 'font-medium text-on-brand' : 'text-ink',
          )}
        >
          <span className="relative">
            <Shape size={23} weight={i === at ? 'fill' : 'regular'} aria-hidden />
            {!!badge && (
              <span className="tabular absolute -end-3 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-mint px-1 text-sm font-medium text-on-mint">
                {badge}
              </span>
            )}
          </span>
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

/** La page montre déjà ce ticket : inutile d'en faire un lien. */
const TICKET_PAGE = /^\/tickets\/(\d+)/;

export default function PatientApp() {
  const { t } = useTranslation();
  const id = useSession((s) => s.user?.id);
  const messages = usePoll(api.notifications, 10_000, id);
  // Une seule lecture pour l'accueil et la barre du bas : elles disent toujours la même chose.
  const tickets = usePoll(api.myTickets, 5000, `mine-${id}`);
  useAlerts(messages.data);
  useLivePosition(id, tickets.data);
  const { pathname } = useLocation();
  const wide = pathname === '/medecins'; // place pour la carte
  const unread = messages.data?.filter((m) => !m.read_at).length ?? 0;

  const asked = Number(TICKET_PAGE.exec(pathname)?.[1]);
  const open = tickets.data?.filter(isOpen) ?? [];
  // Un appel se voit partout, sauf sur l'accueil qui le montre déjà en grand.
  const called = pathname === '/' ? undefined : open.find((x) => x.state !== 'EN_ATTENTE');
  // Sinon la file ne vient que si le patient la demande, et une croix la referme.
  const { queue, set } = usePrefs();
  const live = called ?? open.find((x) => x.id === queue && x.state === 'EN_ATTENTE' && x.day_open);
  const taking = /^\/medecins\/\d+/.test(pathname);
  // Avec plusieurs tickets, l'accueil peut en montrer un autre : la barre ramène au bon.
  const onTicket = pathname === '/' ? open.length < 2 : asked === live?.id;

  return (
    <div className="flex min-h-dvh flex-col">
      <div
        className={cx(
          'mx-auto flex w-full flex-1 flex-col',
          wide ? 'max-w-lg lg:max-w-6xl' : 'max-w-lg',
        )}
      >
        <Toast notices={messages.data} base="/messages" />
        <header className="px-4 py-2">
          <Logo />
        </header>
        <main className="flex min-w-0 flex-1 flex-col px-4 pb-4">
          <Routes>
            <Route index element={<HomePage mine={tickets} />} />
            <Route path="medecins" element={<ChooseDoctor mine={open} />} />
            <Route path="medecins/:doctorId" element={<TakeTicket mine={open} />} />
            <Route path="tickets/:ticketId" element={<TicketPage />} />
            <Route path="historique" element={<HistoryPage />} />
            <Route
              path="messages/:noticeId?"
              element={<MessagesPage messages={messages} tickets={tickets.data} />}
            />
            <Route path="profil" element={<PatientProfile />} />
            <Route path="profil/modifier" element={<EditProfilePage back="/profil" />} />
            <Route path="reglages" element={<SettingsPage back="/profil" />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      {/* Pendant la prise d'un ticket, le bas de l'écran est réservé à la confirmation. */}
      {!taking && (
        <div className="pointer-events-none sticky bottom-0 z-10 space-y-2 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] *:pointer-events-auto">
          {live && (
            <QueueDock
              ticket={live}
              linked={!onTicket}
              onClose={called ? undefined : () => set({ queue: null })}
            />
          )}
          <FloatingNav
            items={[
              { to: '/', icon: TicketIcon, label: t('patient.tabs.home') },
              {
                to: '/messages',
                icon: BellIcon,
                label: t('patient.tabs.messages'),
                badge: unread,
              },
              {
                to: '/historique',
                icon: ClockCounterClockwiseIcon,
                label: t('patient.tabs.history'),
              },
              { to: '/profil', icon: UserIcon, label: t('patient.tabs.profile') },
            ]}
          />
        </div>
      )}
    </div>
  );
}
