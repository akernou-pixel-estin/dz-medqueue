// L'espace de la secrétaire : un poste de travail sur ordinateur, menu en haut comme le médecin.
import {
  CalendarDotsIcon,
  AddressBookIcon,
  ChartPieSliceIcon,
  HandshakeIcon,
  UserListIcon,
} from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Route, Routes } from 'react-router';
import { EditProfilePage, ProfilePage } from '../account/ProfilePage';
import { SettingsPage } from '../account/SettingsPage';
import { api } from '../api/client';
import { useSession } from '../auth/session';
import { useErrorText } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';
import { InboxContext, NoticePage, useStaffInbox } from '../staff/notices';
import { Toast } from '../notices/NoticeCenter';
import { PatientPage, PatientsPage } from '../staff/PatientsPage';
import { ReportPage } from '../staff/ReportPage';
import { TeamPage } from '../staff/TeamPage';
import { WeekPage } from '../staff/WeekPage';
import { TopBar } from '../staff/TopBar';
import { useForgetDay, useOpenTicket } from '../staff/useQueue';
import { Loading, LoadError } from '../ui';
import { DeskPage } from './DeskPage';

export default function SecretaryApp({ notFound }: { notFound: ReactNode }) {
  const { t } = useTranslation();
  const text = useErrorText();
  const openTicket = useOpenTicket();
  useForgetDay();
  const user = useSession((s) => s.user);
  const inbox = useStaffInbox();
  const doctors = usePoll(api.staff.doctors, 10_000, 'doctors');
  if (!user) return null;
  const alone = doctors.data?.length === 0; // aucun médecin ne l'a encore acceptée
  return (
    <InboxContext value={inbox}>
      <div className="min-h-dvh">
        <TopBar
          user={user}
          onTicket={(id) => void openTicket(id)}
          items={[
            ...(alone
              ? []
              : [
                  { to: '/', icon: UserListIcon, label: t('desk.navDay') },
                  { to: '/semaine', icon: CalendarDotsIcon, label: t('week.nav') },
                  { to: '/patients', icon: AddressBookIcon, label: t('staff.nav.patients') },
                  { to: '/bilan', icon: ChartPieSliceIcon, label: t('staff.nav.stats') },
                ]),
            { to: '/equipe', icon: HandshakeIcon, label: t('team.nav') },
          ]}
        />
        <Toast notices={inbox.loaded} base="/notifications" />
        <main className="mx-auto max-w-[92rem] px-4 py-5 lg:px-6">
          {doctors.data ? (
            <Routes>
              <Route index element={alone ? <TeamPage /> : <DeskPage doctors={doctors.data} />} />
              <Route path="semaine" element={<WeekPage doctors={doctors.data} />} />
              <Route path="patients" element={<PatientsPage />} />
              <Route path="patients/:patientId" element={<PatientPage />} />
              <Route path="bilan" element={<ReportPage />} />
              <Route path="equipe" element={<TeamPage />} />
              <Route
                path="notifications/:noticeId?"
                element={<NoticePage onTicket={(id) => void openTicket(id)} />}
              />
              <Route path="profil" element={<ProfilePage />} />
              <Route path="profil/modifier" element={<EditProfilePage back="/profil" />} />
              <Route path="reglages" element={<SettingsPage back="/" desk />} />
              <Route path="*" element={notFound} />
            </Routes>
          ) : doctors.error ? (
            <LoadError message={text(doctors.error)} onRetry={doctors.refresh} />
          ) : (
            <Loading />
          )}
        </main>
      </div>
    </InboxContext>
  );
}
