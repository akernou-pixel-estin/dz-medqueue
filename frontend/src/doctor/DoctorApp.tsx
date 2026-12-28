// L'espace du médecin : peu de choses à l'écran, en grand. Le patient d'abord.
import {
  ChartLineUpIcon,
  ClockUserIcon,
  FolderUserIcon,
  HospitalIcon,
  StethoscopeIcon,
} from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Route, Routes } from 'react-router';
import { EditProfilePage, ProfilePage } from '../account/ProfilePage';
import { SettingsPage } from '../account/SettingsPage';
import { api } from '../api/client';
import { useSession } from '../auth/session';
import { usePoll } from '../lib/usePoll';
import { InboxContext, NoticePage, useStaffInbox } from '../staff/notices';
import { useForgetDay } from '../staff/useQueue';
import { Toast } from '../notices/NoticeCenter';
import { PatientPage, PatientsPage } from '../staff/PatientsPage';
import { openingsOf, useWeek } from '../staff/WeekPage';
import { TopBar } from '../staff/TopBar';
import { ActivityPage } from './ActivityPage';
import { ConsultationPage } from './ConsultationPage';
import { FollowPage } from './FollowPage';
import { PracticePage } from './PracticePage';

export default function DoctorApp({ notFound }: { notFound: ReactNode }) {
  const { t } = useTranslation();
  const user = useSession((s) => s.user);
  const inbox = useStaffInbox();
  useForgetDay();
  const links = usePoll(api.staff.links, 15_000, 'links');
  const week = useWeek(user?.id ?? null);
  if (!user) return null;
  const waiting =
    (links.data?.filter((x) => x.status === 'EN_ATTENTE').length ?? 0) +
    openingsOf(week.data ?? undefined).length;
  return (
    <InboxContext value={inbox}>
      {/* La couleur de l'espace est celle de sa spécialité. */}
      <div data-tone={user.specialty?.family} className="min-h-dvh">
        <TopBar
          user={user}
          items={[
            { to: '/', icon: StethoscopeIcon, label: t('doc.navNow') },
            { to: '/suivi', icon: ClockUserIcon, label: t('doc.navDay') },
            { to: '/patients', icon: FolderUserIcon, label: t('doc.navPatients') },
            { to: '/activite', icon: ChartLineUpIcon, label: t('doc.navReport') },
            { to: '/cabinet', icon: HospitalIcon, label: t('doc.navPractice'), badge: waiting },
          ]}
        />
        <Toast notices={inbox.loaded} base="/notifications" />
        <main className="mx-auto max-w-7xl px-4 py-5 lg:px-8 lg:py-7">
          <Routes>
            <Route index element={<ConsultationPage />} />
            <Route path="suivi" element={<FollowPage />} />
            <Route path="patients" element={<PatientsPage />} />
            <Route path="patients/:patientId" element={<PatientPage />} />
            <Route path="activite" element={<ActivityPage />} />
            <Route path="cabinet" element={<PracticePage />} />
            <Route path="notifications/:noticeId?" element={<NoticePage />} />
            <Route path="profil" element={<ProfilePage />} />
            <Route path="profil/modifier" element={<EditProfilePage back="/profil" />} />
            <Route path="reglages" element={<SettingsPage back="/" desk />} />
            <Route path="*" element={notFound} />
          </Routes>
        </main>
      </div>
    </InboxContext>
  );
}
