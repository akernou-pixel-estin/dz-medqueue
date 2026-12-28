// L'entrée du cabinet : une page d'ordinateur, faite pour la secrétaire et le médecin.
import {
  ArrowLeftIcon,
  CheckIcon,
  HeadsetIcon,
  StethoscopeIcon,
  UserIcon,
} from '@phosphor-icons/react';
import { lazy, Suspense, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, type Commune, type Specialty } from '../api/client';
import building from '../assets/imgmsauto-1.webp';
import team from '../assets/imgmsauto-2.webp';
import { specialtyName } from '../i18n';
import { useAction } from '../lib/useAction';
import { Button, cx, Field, Input, LangPicker, Logo, Message } from '../ui';
import type { Point } from '../ui/PointMap';
import { LINK, LoginForm } from './AuthPages';
import {
  checkPerson,
  cleanPerson,
  cleanPhone,
  NOBODY,
  PersonFields,
  PHONE,
  PlaceField,
  SpecialtyPicker,
} from './fields';
import { useSession } from './session';

const PointMap = lazy(() => import('../ui/PointMap'));

const JOBS = {
  SECRETAIRE: { photo: building, look: 'object-[100%_30%]', icon: HeadsetIcon, to: 'secretaire' },
  MEDECIN: { photo: team, look: 'object-[60%_40%]', icon: StethoscopeIcon, to: 'medecin' },
} as const;
type Job = keyof typeof JOBS;

function PatientLink({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <Link
      to="/"
      onClick={() => useSession.getState().asPatient()}
      className={cx(
        'inline-flex min-h-11 items-center gap-2 px-2 font-medium underline',
        className,
      )}
    >
      <UserIcon size={20} aria-hidden />
      {t('door.patient')}
    </Link>
  );
}

const SIGNUP = [
  { job: 'MEDECIN', title: 'door.doctorTitle', color: 'bg-night text-on-night' },
  { job: 'SECRETAIRE', title: 'door.secretaryTitle', color: 'bg-tone text-on-tone' },
] as const;

/** Une seule connexion pour tout le cabinet. Les deux inscriptions sont en bas. */
export function StaffLogin() {
  const { t } = useTranslation();
  return (
    <div className="relative min-h-dvh bg-sheet lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(28rem,1fr)]">
      <aside className="relative h-72 text-on-night lg:sticky lg:top-0 lg:h-dvh">
        {/* La photo se fond dans la page, sans bord ni cadre. */}
        <div className="absolute inset-0 overflow-hidden max-lg:melt-down lg:-end-16 lg:melt-end">
          <img
            src={JOBS.MEDECIN.photo}
            alt=""
            className={cx('absolute inset-0 size-full object-cover', JOBS.MEDECIN.look)}
          />
          <span className="absolute inset-0 bg-night opacity-45 mix-blend-color" />
          <span className="absolute inset-0 bg-linear-to-t from-night via-night/80 via-50% to-night/50 lg:via-night/40" />
        </div>
        <div className="relative flex h-full flex-col px-5 py-4 lg:px-10 lg:py-8">
          <div className="flex items-center justify-between">
            <Logo light />
            <span className="lg:hidden">
              <LangPicker light />
            </span>
          </div>
          <div className="mt-auto max-w-lg max-lg:mb-16">
            <p className="text-2xl font-medium text-balance lg:text-3xl">{t('door.hello')}</p>
            <p className="mt-3 text-lg max-lg:hidden">{t('door.does')}</p>
          </div>
        </div>
      </aside>
      <main className="relative flex flex-col px-5 pb-10 lg:min-h-dvh lg:px-12 lg:py-8">
        <div className="hidden items-center justify-between gap-4 lg:flex">
          <PatientLink />
          <LangPicker />
        </div>
        <div className="mx-auto my-auto w-full max-w-md lg:py-8">
          <h1 className="text-2xl">{t('door.login')}</h1>
          <p className="mb-6 text-ink-2">{t('door.both')}</p>
          <LoginForm />
          <div className="mt-8 border-t border-line pt-5">
            <p className="mb-3">{t('door.new')}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {SIGNUP.map(({ job, title, color }) => {
                const { icon: Shape, to } = JOBS[job];
                return (
                  <Link
                    key={job}
                    to={`/cabinet/${to}`}
                    data-tone="mint"
                    className={cx(
                      'glossy flex min-h-16 items-center gap-3 rounded-button px-4 py-2 text-lg leading-tight font-medium transition-[scale] active:scale-[0.98]',
                      color,
                    )}
                  >
                    <Shape
                      size={28}
                      weight="fill"
                      className={cx('shrink-0', job === 'MEDECIN' && 'text-mint')}
                      aria-hidden
                    />
                    {t(title)}
                  </Link>
                );
              })}
            </div>
          </div>
          <PatientLink className="mt-4 lg:hidden" />
        </div>
      </main>
    </div>
  );
}

function RegisterFrame(props: { job: Job; title: string; intro: string; children: ReactNode }) {
  const { t } = useTranslation();
  const { photo, look } = JOBS[props.job];
  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <div className="absolute inset-x-0 top-0 h-80 melt-down lg:start-1/3" aria-hidden>
        <div className="absolute inset-0 rtl:-scale-x-100">
          <img
            src={photo}
            alt=""
            className={cx(
              'size-full mask-l-from-40% mask-l-to-100% object-cover opacity-70 max-lg:opacity-25 rtl:-scale-x-100 dark:opacity-45',
              look,
            )}
          />
        </div>
      </div>
      <header className="relative flex flex-wrap items-center justify-between gap-3 px-5 py-4 lg:px-10">
        <Logo />
        <LangPicker />
      </header>
      <main className="relative mx-auto w-full max-w-5xl px-5 pt-2 pb-10">
        <Link to="/cabinet" className={cx(LINK, 'gap-2')}>
          <ArrowLeftIcon size={20} className="rtl:-scale-x-100" aria-hidden />
          {t('door.back')}
        </Link>
        <h1 className="mt-2 text-2xl">{props.title}</h1>
        <p className="mt-1 mb-6 max-w-md text-lg">{props.intro}</p>
        {props.children}
      </main>
    </div>
  );
}

const BOX = 'rounded-sheet bg-sheet p-5 lg:p-7';

export function SecretaryRegister() {
  const { t } = useTranslation();
  const open = useSession((s) => s.open);
  const { run, busy, error } = useAction();
  const [person, setPerson] = useState(NOBODY);
  const [errors, setErrors] = useState<ReturnType<typeof checkPerson>>({});
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = checkPerson(person);
    setErrors(found);
    if (Object.keys(found).length) return;
    void run('register', async () => open(await api.registerSecretary(cleanPerson(person))));
  };
  return (
    <RegisterFrame
      job="SECRETAIRE"
      title={t('door.secretaryTitle')}
      intro={t('door.secretaryIntro')}
    >
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <form onSubmit={submit} noValidate className={cx(BOX, 'space-y-4')}>
          <PersonFields
            value={person}
            errors={errors}
            onChange={setPerson}
            phoneHint="door.phoneSecretary"
          />
          {error && <Message tone="error">{error}</Message>}
          <Button type="submit" size="large" className="w-full" busy={busy !== null}>
            {t('door.secretaryCreate')}
          </Button>
        </form>
        <section className="overflow-hidden rounded-sheet bg-night text-on-night">
          <div className="p-6">
            <h2 className="mb-4 text-xl">{t('door.after')}</h2>
            <ol className="space-y-4">
              {[1, 2, 3].map((n) => (
                <li key={n} className="flex gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-mint font-medium text-on-mint">
                    {n}
                  </span>
                  {t(`door.after${n}`)}
                </li>
              ))}
            </ol>
          </div>
        </section>
      </div>
    </RegisterFrame>
  );
}

const STEPS = ['you', 'job', 'place'] as const;

/** Trois étapes, dans l'ordre : la personne, sa spécialité, puis son cabinet sur la carte. */
export function DoctorRegister() {
  const { t } = useTranslation();
  const open = useSession((s) => s.open);
  const { run, busy, error } = useAction();
  const [step, setStep] = useState(0);
  const [person, setPerson] = useState(NOBODY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [code, setCode] = useState<string | null>(null);
  const [order, setOrder] = useState('');
  const [place, setPlace] = useState({ name: '', address: '', phone: '' });
  const [commune, setCommune] = useState<Commune | null>(null);
  const [pin, setPin] = useState<Point | null>(null);
  useEffect(() => {
    void run('load', async () => setSpecialties(await api.specialties()));
  }, [run]);
  const specialty = specialties.find((s) => s.code === code);

  const check = (): Record<string, string> => {
    if (step === 0) return checkPerson(person);
    const found: Record<string, string> = {};
    if (step === 1) {
      if (!specialty) found.specialty = 'door.needSpecialty';
      if (!/^[A-Za-z0-9/ .-]{3,30}$/.test(order.trim())) found.order = 'door.badOrder';
      return found;
    }
    if (place.name.trim().length < 2) found.name = 'auth.required';
    if (place.address.trim().length < 3) found.address = 'auth.required';
    if (!PHONE.test(cleanPhone(place.phone))) found.phone = 'auth.badPhone';
    if (!commune) found.commune = 'auth.required';
    return found;
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = check();
    setErrors(found);
    if (Object.keys(found).length) return;
    if (step < 2) return setStep(step + 1);
    void run('register', async () =>
      open(
        await api.registerDoctor({
          ...cleanPerson(person),
          specialty_id: specialty!.id,
          order_number: order.trim(),
          practice: {
            name: place.name.trim(),
            address: place.address.trim(),
            phone: cleanPhone(place.phone),
            commune_id: commune!.id,
            latitude: pin?.latitude ?? null,
            longitude: pin?.longitude ?? null,
          },
        }),
      ),
    );
  };
  const text = (name: keyof typeof place, label: string, hint?: string) => (
    <Field label={t(label)} hint={hint && t(hint)} error={errors[name] && t(errors[name])}>
      {(p) => (
        <Input
          {...p}
          type={name === 'phone' ? 'tel' : 'text'}
          dir={name === 'phone' ? 'ltr' : 'auto'}
          maxLength={name === 'address' ? 200 : 120}
          value={place[name]}
          onChange={(e) => setPlace({ ...place, [name]: e.target.value })}
        />
      )}
    </Field>
  );

  return (
    <RegisterFrame job="MEDECIN" title={t('door.doctorTitle')} intro={t('door.doctorIntro')}>
      <ol className="mb-4 flex gap-2">
        {STEPS.map((name, i) => (
          <li
            key={name}
            aria-current={i === step ? 'step' : undefined}
            className={cx(
              'flex min-h-12 items-center gap-2 rounded-control px-3 font-medium sm:flex-1',
              i === step && 'flex-1',
              i === step ? 'bg-night text-on-night' : i < step ? 'bg-tint' : 'bg-sheet text-ink-2',
            )}
          >
            <span
              className={cx(
                'grid size-7 shrink-0 place-items-center rounded-full',
                i === step ? 'bg-mint text-on-mint' : 'bg-tint text-ink',
              )}
            >
              {i < step ? <CheckIcon size={16} weight="bold" aria-hidden /> : i + 1}
            </span>
            <span className={cx(i !== step && 'max-sm:sr-only')}>{t(`door.${name}`)}</span>
          </li>
        ))}
      </ol>
      <form onSubmit={submit} noValidate className={cx(BOX, 'space-y-5')}>
        {step === 0 && (
          <PersonFields
            value={person}
            errors={errors}
            onChange={setPerson}
            phoneHint="door.phoneDoctor"
          />
        )}
        {step === 1 && (
          <>
            <Field
              label={t('door.order')}
              hint={t('door.orderHint')}
              error={errors.order && t(errors.order)}
            >
              {(p) => (
                <Input
                  {...p}
                  dir="ltr"
                  className="max-w-sm"
                  value={order}
                  onChange={(e) => setOrder(e.target.value)}
                />
              )}
            </Field>
            <div>
              <h2 className="mb-2 text-lg">
                {specialty
                  ? t('door.chosen', { name: specialtyName(specialty) })
                  : t('door.specialty')}
              </h2>
              {errors.specialty && !specialty && (
                <Message tone="error">{t(errors.specialty)}</Message>
              )}
              <div className="mt-3">
                <SpecialtyPicker options={specialties} value={code} onChange={setCode} />
              </div>
            </div>
          </>
        )}
        {step === 2 && (
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-4">
              {text('name', 'door.practice', 'door.practiceHint')}
              {text('phone', 'door.practicePhone', 'door.phoneCabinet')}
              <PlaceField
                required
                value={commune}
                onChange={(c) => {
                  setCommune(c);
                  setPin(null);
                }}
                error={errors.commune && t(errors.commune)}
              />
              {text('address', 'door.address')}
            </div>
            <div>
              <p className="mb-1 font-medium">{t('auth.pin')}</p>
              {commune ? (
                <Suspense fallback={<div className="h-64 rounded-control bg-tint" />}>
                  <PointMap at={pin ?? commune} onMove={setPin} />
                </Suspense>
              ) : (
                <p className="grid h-64 place-items-center rounded-control bg-tint px-6 text-center">
                  {t('door.mapFirst')}
                </p>
              )}
              <p className="mt-2 text-sm text-ink-2">{t('auth.pinHelp')}</p>
            </div>
          </div>
        )}
        {error && <Message tone="error">{error}</Message>}
        <div className="flex justify-between gap-3">
          {step > 0 ? (
            <Button look="quiet" size="large" onClick={() => setStep(step - 1)}>
              {t('common.back')}
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" size="large" busy={busy === 'register'}>
            {t(step < 2 ? 'door.continue' : 'door.doctorCreate')}
          </Button>
        </div>
      </form>
    </RegisterFrame>
  );
}
