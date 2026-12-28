import { ArrowRightIcon, BriefcaseIcon } from '@phosphor-icons/react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api, type Commune } from '../api/client';
import photo from '../assets/imgpauto.webp';
import { useAction } from '../lib/useAction';
import { Button, Field, Input, LangPicker, Logo, Message } from '../ui';
import {
  BirthField,
  checkPerson,
  cleanPerson,
  EMAIL,
  goodBirth,
  NOBODY,
  PasswordField,
  PersonFields,
  PlaceField,
} from './fields';
import { useSession } from './session';

export const LINK = 'inline-flex min-h-11 items-center font-medium text-brand-ink underline';

/** La flèche d'un lien : elle avance quand on s'approche. */
export const Go = () => (
  <span className="transition-transform group-hover:translate-x-1 rtl:group-hover:-translate-x-1">
    <ArrowRightIcon size={22} className="rtl:-scale-x-100" aria-hidden />
  </span>
);

/** L'entrée des patients : pensée pour un téléphone. La photo se fond dans la page. */
function PatientDoor({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(26rem,1fr)]">
      <aside className="relative h-80 text-on-night lg:sticky lg:top-0 lg:h-dvh">
        <div className="absolute inset-0 overflow-hidden max-lg:melt-down lg:-end-16 lg:melt-end">
          <img
            src={photo}
            alt=""
            width={787}
            height={737}
            className="size-full object-cover object-[50%_72%] lg:object-center"
          />
          <span className="absolute inset-0 bg-night opacity-20 mix-blend-color" />
          <span className="absolute inset-0 bg-linear-to-t from-night via-night/80 via-50% to-night/50 lg:via-night/25" />
        </div>
        <div className="relative flex h-full flex-col px-5 py-4 lg:px-10 lg:py-8">
          <div className="flex items-center justify-between">
            <Logo light />
            <span className="lg:hidden">
              <LangPicker light />
            </span>
          </div>
          <p className="mt-auto max-w-md text-2xl font-medium text-balance max-lg:mb-20 lg:text-3xl">
            {t('auth.tagline')}
          </p>
        </div>
      </aside>
      <main className="relative mx-auto flex w-full max-w-md flex-col px-5 pb-8 lg:py-8">
        <div className="hidden justify-end lg:flex">
          <LangPicker />
        </div>
        <div className="lg:my-auto lg:py-6">
          <h1 className="mb-5 text-2xl">{title}</h1>
          {children}
          <Link
            to="/cabinet"
            className="glass group mt-8 flex min-h-14 items-center gap-3 rounded-button px-4 font-medium text-brand-ink active:scale-[0.98]"
          >
            <BriefcaseIcon size={22} aria-hidden />
            <span className="flex-1">{t('auth.staffDoor')}</span>
            <Go />
          </Link>
        </div>
      </main>
    </div>
  );
}

/** Le même formulaire pour tous ; seule la page autour change. */
export function LoginForm() {
  const { t } = useTranslation();
  const { open, expired } = useSession();
  const { run, busy, error } = useAction();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (!EMAIL.test(email.trim())) found.email = t('auth.badEmail');
    if (!password) found.password = t('auth.required');
    setErrors(found);
    if (Object.keys(found).length) return;
    void run('login', async () => open(await api.login({ email: email.trim(), password })));
  };
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {expired && !error && <Message tone="you">{t('auth.expired')}</Message>}
      {error && <Message tone="error">{error}</Message>}
      <Field label={t('auth.email')} error={errors.email}>
        {(p) => (
          <Input
            {...p}
            type="email"
            dir="ltr"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <PasswordField value={password} onChange={setPassword} error={errors.password} />
      <Button type="submit" size="large" className="w-full" busy={busy !== null}>
        {t('auth.login')}
      </Button>
    </form>
  );
}

export function LoginPage() {
  const { t } = useTranslation();
  return (
    <PatientDoor title={t('auth.loginTitle')}>
      <LoginForm />
      <p className="mt-4">
        {t('auth.noAccount')}{' '}
        <Link to="/inscription" className={LINK}>
          {t('auth.registerTitle')}
        </Link>
      </p>
    </PatientDoor>
  );
}

export function RegisterPage() {
  const { t } = useTranslation();
  const open = useSession((s) => s.open);
  const { run, busy, error } = useAction();
  const [person, setPerson] = useState(NOBODY);
  const [commune, setCommune] = useState<Commune | null>(null);
  const [started, setStarted] = useState(false);
  const [birth, setBirth] = useState('');
  const [errors, setErrors] = useState<
    ReturnType<typeof checkPerson> & { birth?: string; commune?: string }
  >({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found: typeof errors = checkPerson(person);
    if (!goodBirth(birth)) found.birth = 'auth.badBirth';
    if (started) found.commune = 'auth.communeMissing';
    setErrors(found);
    if (Object.keys(found).length) return;
    void run('register', async () =>
      open(
        await api.register({
          ...cleanPerson(person),
          birth_date: birth,
          commune_id: commune?.id ?? null,
        }),
      ),
    );
  };
  return (
    <PatientDoor title={t('auth.registerTitle')}>
      <form onSubmit={submit} noValidate className="space-y-4">
        <PersonFields value={person} errors={errors} onChange={setPerson} />
        <BirthField value={birth} onChange={setBirth} error={errors.birth && t(errors.birth)} />
        <PlaceField
          value={commune}
          onChange={(place, half) => {
            setCommune(place);
            setStarted(half);
          }}
          hint={t('auth.communeHint')}
          error={errors.commune && started ? t(errors.commune) : null}
        />
        {error && <Message tone="error">{error}</Message>}
        <Button type="submit" size="large" className="w-full" busy={busy !== null}>
          {t('auth.register')}
        </Button>
      </form>
      <p className="mt-4">
        {t('auth.hasAccount')}{' '}
        <Link to="/" className={LINK}>
          {t('auth.login')}
        </Link>
      </p>
    </PatientDoor>
  );
}
