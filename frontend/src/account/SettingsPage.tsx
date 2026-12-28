import { CaretDownIcon, SignOutIcon, UserCircleIcon } from '@phosphor-icons/react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { api } from '../api/client';
import { PasswordField } from '../auth/fields';
import { useSession } from '../auth/session';
import { LANGS, setLang, specialtyName, type Lang } from '../i18n';
import { usePrefs, type Prefs } from '../lib/prefs';
import { useAction } from '../lib/useAction';
import { chime } from '../lib/useAlerts';
import { BackButton, Button, cx, Message, Switch } from '../ui';
import { Avatar } from '../ui/Avatar';

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-sheet bg-sheet px-5 py-4">
      <h2 className="mb-2 text-lg">{title}</h2>
      {children}
    </section>
  );
}

/** Choix côte à côte. La valeur choisie est pleine : on la voit sans lire. */
export function Pick<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  /** Posé sur le fond de la page, et non dans une zone blanche. */
  raised?: boolean;
  /** Sur ordinateur : la question à gauche, la réponse à droite. */
  row?: boolean;
}) {
  return (
    <div
      className={cx(
        'py-2',
        props.row && 'items-center gap-6 md:grid md:grid-cols-[minmax(0,1fr)_minmax(20rem,1.2fr)]',
      )}
    >
      <p className={cx('font-medium', props.row ? 'max-md:mb-1.5' : 'mb-1.5')}>{props.label}</p>
      <div
        role="group"
        aria-label={props.label}
        className={cx('flex rounded-control p-1', props.raised ? 'bg-sheet' : 'bg-ground')}
      >
        {props.options.map((o) => (
          <button
            key={o.value}
            type="button"
            lang={/^(fr|en|ar)$/.test(o.value) ? o.value : undefined}
            aria-pressed={props.value === o.value}
            onClick={() => props.onChange(o.value)}
            className={cx(
              'min-h-11 flex-1 rounded-chip px-2 font-medium',
              props.value === o.value ? 'bg-brand text-on-brand' : 'text-ink hover:bg-tint',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function PasswordForm({ open: shown }: { open?: boolean }) {
  const { t } = useTranslation();
  const open = useSession((s) => s.open);
  const { run, busy, error } = useAction();
  const [form, setForm] = useState({ current: '', new: '' });
  const [short, setShort] = useState(false);
  const [saved, setSaved] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    setShort(form.new.length < 10);
    if (form.new.length < 10 || !form.current) return;
    if (await run('password', async () => open(await api.changePassword(form)))) {
      setForm({ current: '', new: '' });
      setSaved(true);
    }
  };
  const body = (
    <>
      <form onSubmit={submit} noValidate className="space-y-3 pt-2 pb-2">
        <PasswordField
          label={t('settings.current')}
          value={form.current}
          onChange={(current) => setForm({ ...form, current })}
        />
        <PasswordField
          isNew
          label={t('settings.newPassword')}
          value={form.new}
          onChange={(value) => setForm({ ...form, new: value })}
          error={short ? t('auth.badPassword') : null}
        />
        {error && <Message tone="error">{error}</Message>}
        <Button type="submit" busy={busy !== null}>
          {t('settings.change')}
        </Button>
      </form>
      {saved && <Message>{t('settings.passwordSaved')}</Message>}
    </>
  );
  if (shown)
    return (
      <>
        <h3 className="font-medium">{t('settings.password')}</h3>
        {body}
      </>
    );
  return (
    <details className="group">
      <summary className="flex min-h-12 list-none items-center justify-between gap-3 font-medium [&::-webkit-details-marker]:hidden">
        {t('settings.password')}
        <CaretDownIcon size={20} className="text-ink-2 group-open:rotate-180" aria-hidden />
      </summary>
      {body}
    </details>
  );
}

/** Une colonne pour le patient, sur téléphone. `desk` : la page large du cabinet, sur ordinateur. */
export function SettingsPage({ back, desk }: { back: string; desk?: boolean }) {
  const { t, i18n } = useTranslation();
  const prefs = usePrefs();
  const { close, user } = useSession();
  const [blocked, setBlocked] = useState(false);
  const canBanner = 'Notification' in window;

  const setBanner = async (on: boolean) => {
    setBlocked(false);
    if (!on) return prefs.set({ banner: false });
    const ok = (await Notification.requestPermission()) === 'granted';
    prefs.set({ banner: ok });
    setBlocked(!ok);
  };

  const display = (
    <Block title={t('settings.display')}>
      <Pick<Lang>
        row={desk}
        label={t('profile.language')}
        value={i18n.language as Lang}
        options={LANGS}
        onChange={setLang}
      />
      <Pick<Prefs['theme']>
        row={desk}
        label={t('settings.theme')}
        value={prefs.theme}
        onChange={(theme) => prefs.set({ theme })}
        options={[
          { value: 'light', label: t('settings.light') },
          { value: 'dark', label: t('settings.dark') },
          { value: 'auto', label: t('settings.auto') },
        ]}
      />
      <Pick<Prefs['size']>
        row={desk}
        label={t('settings.size')}
        value={prefs.size}
        onChange={(size) => prefs.set({ size })}
        options={[
          { value: 'normal', label: t('settings.normal') },
          { value: 'large', label: t('settings.large') },
          { value: 'huge', label: t('settings.huge') },
        ]}
      />
      <Switch
        label={t('settings.simple')}
        help={t('settings.simpleHelp')}
        checked={prefs.simple}
        onChange={(simple) => prefs.set({ simple })}
      />
      <Switch
        label={t('settings.calm')}
        help={t('settings.calmHelp')}
        checked={prefs.calm}
        onChange={(calm) => prefs.set({ calm })}
      />
    </Block>
  );
  const alerts = (
    <Block title={t('settings.alerts')}>
      <Switch
        label={t('settings.sound')}
        help={t(desk ? 'settings.soundDesk' : 'settings.soundHelp')}
        checked={prefs.sound}
        onChange={(sound) => {
          prefs.set({ sound });
          if (sound) chime();
        }}
      />
      {canBanner && (
        <Switch
          label={t('settings.banner')}
          help={t('settings.bannerHelp')}
          checked={prefs.banner}
          onChange={(on) => void setBanner(on)}
        />
      )}
      {blocked && <Message tone="you">{t('settings.bannerBlocked')}</Message>}
    </Block>
  );
  const logout = (
    <Button look="dangerQuiet" icon={SignOutIcon} className="-ms-4" onClick={close}>
      {t('common.logout')}
    </Button>
  );

  if (desk && user)
    return (
      <div className="mx-auto max-w-6xl">
        <h1 className="mb-4 text-2xl">{t('settings.title')}</h1>
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <section className="rounded-sheet bg-sheet p-5 lg:sticky lg:top-5">
            <Avatar size="large" id={user.id} name={user.full_name} photoAt={user.photo_at} />
            <h2 className="mt-3 text-xl">{user.full_name}</h2>
            <p>{user.specialty ? specialtyName(user.specialty) : t(`staff.role.${user.role}`)}</p>
            <p className="ltr truncate text-ink-2">{user.email}</p>
            <Link
              to="/profil"
              className="mt-3 flex min-h-11 items-center gap-2 font-medium text-brand-ink hover:underline"
            >
              <UserCircleIcon size={22} aria-hidden />
              {t('settings.toProfile')}
            </Link>
            {logout}
          </section>
          <div className="space-y-4">
            {display}
            <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
              {alerts}
              <Block title={t('settings.account')}>
                <PasswordForm open />
              </Block>
            </div>
          </div>
        </div>
      </div>
    );
  return (
    <div className="mx-auto w-full max-w-lg space-y-4 pt-2 pb-6">
      <div>
        <BackButton to={back} />
        <h1 className="text-2xl">{t('settings.title')}</h1>
      </div>
      {display}
      {alerts}
      <Block title={t('settings.account')}>
        <PasswordForm />
        {logout}
      </Block>
    </div>
  );
}
