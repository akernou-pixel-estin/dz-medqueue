import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router';
import { useNetwork } from './api/client';
import { LoginPage, RegisterPage } from './auth/AuthPages';
import { useSession } from './auth/session';
import i18n from './i18n';
import { Button, Empty, Loading, LoadError } from './ui';

// Le téléphone d'un patient ne télécharge pas l'interface du cabinet, et inversement.
const PatientApp = lazy(() => import('./patient/PatientApp'));
const SecretaryApp = lazy(() => import('./secretary/SecretaryApp'));
const DoctorApp = lazy(() => import('./doctor/DoctorApp'));
const door = () => import('./auth/StaffDoor');
const StaffLogin = lazy(() => door().then((m) => ({ default: m.StaffLogin })));
const SecretaryRegister = lazy(() => door().then((m) => ({ default: m.SecretaryRegister })));
const DoctorRegister = lazy(() => door().then((m) => ({ default: m.DoctorRegister })));

/** Une erreur imprévue affiche une explication, jamais un écran blanc. */
class CrashGuard extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };
  static getDerivedStateFromError = () => ({ crashed: true });
  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main className="mx-auto max-w-lg px-6">
        <Empty title={i18n.t('network.crash')}>
          <Button onClick={() => location.reload()}>{i18n.t('network.reload')}</Button>
        </Empty>
      </main>
    );
  }
}

function WakingBanner() {
  const slow = useNetwork((s) => s.slow);
  const { t } = useTranslation();
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-50">
      {slow > 0 && (
        <p className="bg-night px-4 py-2 text-center text-on-night">{t('network.waking')}</p>
      )}
    </div>
  );
}

function NotFound() {
  const { t } = useTranslation();
  return (
    <Empty title={t('common.notFound')}>
      <Link to="/" className="font-medium text-brand-ink underline">
        {t('common.home')}
      </Link>
    </Empty>
  );
}

function Content() {
  const { user, status, restore, atWork } = useSession();
  const { t } = useTranslation();
  useEffect(() => void restore(), [restore]);

  if (status !== 'ready')
    return (
      <main className="mx-auto max-w-lg px-6 py-12">
        {status === 'loading' ? (
          <Loading />
        ) : (
          <LoadError message={t('network.unreachableHelp')} onRetry={() => void restore()} />
        )}
      </main>
    );
  if (!user)
    return (
      <Routes>
        <Route path="/inscription" element={<RegisterPage />} />
        <Route path="/cabinet" element={<StaffLogin />} />
        <Route path="/cabinet/secretaire" element={<SecretaryRegister />} />
        <Route path="/cabinet/medecin" element={<DoctorRegister />} />
        <Route path="*" element={atWork ? <Navigate to="/cabinet" replace /> : <LoginPage />} />
      </Routes>
    );
  const Space = { PATIENT: PatientApp, SECRETAIRE: SecretaryApp, MEDECIN: DoctorApp }[user.role];
  return (
    <Routes>
      {[
        '/inscription',
        '/cabinet/secretaire',
        ...(user.role === 'MEDECIN' ? [] : ['/cabinet']),
      ].map((path) => (
        <Route key={path} path={path} element={<Navigate to="/" replace />} />
      ))}
      {/* Un médecin qui vient de s'inscrire arrive sur sa première page. */}
      <Route path="/cabinet/medecin" element={<Navigate to="/" replace />} />
      <Route path="*" element={<Space notFound={<NotFound />} />} />
    </Routes>
  );
}

export function App() {
  return (
    <CrashGuard>
      <WakingBanner />
      <BrowserRouter>
        <Suspense
          fallback={
            <main className="mx-auto max-w-lg px-6 py-12">
              <Loading />
            </main>
          }
        >
          <Content />
        </Suspense>
      </BrowserRouter>
    </CrashGuard>
  );
}
