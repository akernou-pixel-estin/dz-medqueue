import {
  CameraIcon,
  GearSixIcon,
  MapPinIcon,
  PencilSimpleIcon,
  SealCheckIcon,
} from '@phosphor-icons/react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { api, type User } from '../api/client';
import { BirthField, cleanPhone, goodBirth, PHONE, PlaceField } from '../auth/fields';
import { useSession } from '../auth/session';
import { placeName, specialtyName } from '../i18n';
import { shrink } from '../lib/image';
import { useAction } from '../lib/useAction';
import { BackButton, Button, cx, Field, Input, Message } from '../ui';
import { Avatar } from '../ui/Avatar';

/** La photo, avec l'appareil photo posé dessus : toucher l'une ou l'autre la change. */
function Photo({ user }: { user: User }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const setUser = useSession((s) => s.setUser);
  const { run, busy, error } = useAction();
  const label = t(user.photo_at ? 'profile.changePhoto' : 'profile.addPhoto');
  return (
    <div className="flex flex-col items-center">
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label={label}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file)
            void run('photo', async () =>
              setUser(await api.setPhoto(await shrink(file, 512, true))),
            );
        }}
      />
      <button
        type="button"
        title={label}
        aria-busy={busy === 'photo' || undefined}
        onClick={() => input.current?.click()}
        className="relative rounded-full ring-4 ring-mint ring-offset-4 ring-offset-sheet"
      >
        <Avatar size="huge" id={user.id} name={user.full_name} photoAt={user.photo_at} />
        <span className="absolute -end-1 -bottom-1 grid size-11 place-items-center rounded-full border-4 border-sheet bg-brand text-on-brand">
          <CameraIcon size={20} aria-hidden />
          <span className="sr-only">{label}</span>
        </span>
      </button>
      {error && (
        <div className="mt-4">
          <Message tone="error">{error}</Message>
        </div>
      )}
    </div>
  );
}

export function EditProfilePage({ back }: { back: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, setUser } = useSession();
  const { run, busy, error } = useAction();
  const [form, setForm] = useState({
    first_name: user?.first_name ?? '',
    last_name: user?.last_name ?? '',
    phone: user?.phone ?? '',
  });
  const [commune, setCommune] = useState(user?.commune ?? null);
  const [birth, setBirth] = useState(user?.birth_date ?? '');
  const [started, setStarted] = useState(false);
  const [noCommune, setNoCommune] = useState(false);
  const [badPhone, setBadPhone] = useState(false);
  const [badBirth, setBadBirth] = useState(false);
  if (!user) return null;
  const desk = user.role !== 'PATIENT'; // le cabinet travaille sur ordinateur

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const phone = cleanPhone(form.phone);
    setBadPhone(!PHONE.test(phone));
    const isPatient = user.role === 'PATIENT';
    const wrongBirth = isPatient && !goodBirth(birth);
    setBadBirth(wrongBirth);
    setNoCommune(started);
    if (!PHONE.test(phone) || wrongBirth || started) return;
    const place = isPatient ? { commune_id: commune?.id ?? null, birth_date: birth } : {};
    if (await run('save', async () => setUser(await api.updateMe({ ...form, phone, ...place }))))
      await navigate(back, { replace: true });
  };
  const field = (name: keyof typeof form, label: string, autoComplete: string) => (
    <Field label={t(label)} error={name === 'phone' && badPhone ? t('auth.badPhone') : null}>
      {(p) => (
        <Input
          {...p}
          required
          maxLength={60}
          type={name === 'phone' ? 'tel' : 'text'}
          dir={name === 'phone' ? 'ltr' : 'auto'}
          autoComplete={autoComplete}
          value={form[name]}
          onChange={(e) => setForm({ ...form, [name]: e.target.value })}
        />
      )}
    </Field>
  );
  return (
    <div className={cx('mx-auto w-full pt-2 pb-6', desk ? 'max-w-4xl' : 'max-w-lg')}>
      <BackButton to={back} />
      <h1 className="mb-4 text-2xl">{t('profile.edit')}</h1>
      <form
        onSubmit={submit}
        className={cx(
          'rounded-sheet bg-sheet p-5',
          desk ? 'grid gap-6 md:grid-cols-[14rem_minmax(0,1fr)] md:p-8' : 'space-y-4',
        )}
      >
        <div className="space-y-4">
          <Photo user={user} />
          {user.photo_at && (
            <Button
              look="dangerQuiet"
              className="mx-auto flex!"
              busy={busy === 'remove'}
              onClick={() => run('remove', async () => setUser(await api.removePhoto()))}
            >
              {t('profile.removePhoto')}
            </Button>
          )}
        </div>
        <div className="space-y-4">
          {field('first_name', 'auth.firstName', 'given-name')}
          {field('last_name', 'auth.lastName', 'family-name')}
          {field('phone', 'auth.phone', 'tel')}
          {user.role === 'PATIENT' && (
            <>
              <BirthField
                value={birth}
                onChange={setBirth}
                error={badBirth ? t('auth.badBirth') : null}
              />
              <PlaceField
                value={commune}
                onChange={(place, half) => {
                  setCommune(place);
                  setStarted(half);
                }}
                hint={t('auth.communeHint')}
                error={noCommune && started ? t('auth.communeMissing') : null}
              />
            </>
          )}
          {error && <Message tone="error">{error}</Message>}
          <Button
            type="submit"
            size="large"
            className={desk ? undefined : 'w-full'}
            busy={busy === 'save'}
          >
            {t('common.save')}
          </Button>
        </div>
      </form>
    </div>
  );
}

/** Profil : la personne d'abord, puis deux portes, modifier et régler. */
export function ProfilePage(props: {
  /** Trois chiffres sous le nom. */
  numbers?: [string, number][];
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const user = useSession((s) => s.user);
  if (!user) return null;
  const place = user.practice?.commune ?? user.commune;
  const desk = user.role !== 'PATIENT'; // le cabinet travaille sur ordinateur
  return (
    <div
      className={cx(
        'mx-auto w-full pt-4 pb-6',
        desk
          ? 'grid max-w-4xl items-start gap-4 md:grid-cols-[20rem_minmax(0,1fr)]'
          : 'max-w-lg space-y-4',
      )}
    >
      <section className="rounded-sheet bg-sheet px-5 pt-8 pb-5 text-center">
        <Photo user={user} />
        <h1 className="mt-5 text-2xl">{user.full_name}</h1>
        {user.role !== 'PATIENT' && (
          <p className="text-lg">
            {user.specialty ? specialtyName(user.specialty) : t(`staff.role.${user.role}`)}
            {user.practice && <span className="block">{user.practice.name}</span>}
          </p>
        )}
        {place && (
          <p className="mt-1 inline-flex items-center gap-1 text-ink-2">
            <MapPinIcon size={18} aria-hidden />
            {placeName(place)}
          </p>
        )}
        {user.role === 'MEDECIN' && (
          <p className="mt-2">
            {user.verified ? (
              <span className="inline-flex items-center gap-1 font-medium text-brand-ink">
                <SealCheckIcon size={20} weight="fill" aria-hidden />
                {t('profile.verified')}
              </span>
            ) : (
              <span className="text-ink-2">{t('profile.notVerified')}</span>
            )}
          </p>
        )}
        {props.numbers && (
          <dl className="extra mt-4 grid grid-cols-3">
            {props.numbers.map(([label, count]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-sm text-ink-2">{label}</dt>
                <dd className="tabular text-2xl font-medium">{count}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-4 flex justify-center gap-2">
          <Link
            to="/profil/modifier"
            className="inline-flex min-h-11 items-center gap-2 rounded-control bg-tint px-4 text-sm font-medium text-brand-ink hover:underline"
          >
            <PencilSimpleIcon size={18} aria-hidden />
            {t('profile.edit')}
          </Link>
          <Link
            to="/reglages"
            className="inline-flex min-h-11 items-center gap-2 rounded-control bg-tint px-4 text-sm font-medium text-brand-ink hover:underline"
          >
            <GearSixIcon size={18} aria-hidden />
            {t('settings.title')}
          </Link>
        </div>
      </section>
      {props.children}
      <dl
        className={cx(
          'extra grid gap-3 rounded-sheet bg-sheet p-5',
          desk ? 'gap-5 md:p-8' : 'grid-cols-2 max-sm:grid-cols-1',
        )}
      >
        <div>
          <dt className="text-sm text-ink-2">{t('auth.phone')}</dt>
          <dd className="ltr tabular text-lg">{user.phone ?? t('common.unknown')}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-sm text-ink-2">{t('auth.email')}</dt>
          <dd className="ltr truncate text-lg">{user.email}</dd>
        </div>
        {user.practice && (
          <div>
            <dt className="text-sm text-ink-2">{t('door.place')}</dt>
            <dd className="text-lg">
              {user.practice.name}
              <span className="block">{user.practice.address}</span>
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}
