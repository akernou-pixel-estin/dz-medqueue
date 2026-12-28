import {
  BellIcon,
  CaretRightIcon,
  PaletteIcon,
  SignOutIcon,
  UserCircleIcon,
} from '@phosphor-icons/react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { api, type User } from '../api/client';
import { LINK } from '../auth/AuthPages';
import { PasswordField } from '../auth/fields';
import { checkPair, NewPassword, type PairErrors } from '../auth/NewPassword';
import { useSession } from '../auth/session';
import { LANGS, setLang, specialtyName, type Lang } from '../i18n';
import { canLocate, locate, stopSharing, type LocateError } from '../lib/livePosition';
import { usePrefs, type Prefs } from '../lib/prefs';
import { useAction } from '../lib/useAction';
import { chime } from '../lib/useAlerts';
import { BackButton, Button, cx, Dialog, Message, Switch } from '../ui';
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

const EMPTY = { current: '', password: '', again: '' };

/** Fermé, une seule ligne. Le formulaire s'ouvre au clic, dans sa propre fenêtre. */
function PasswordRow({ desk }: { desk?: boolean }) {
  const { t } = useTranslation();
  const { open, user } = useSession();
  const { run, busy, error } = useAction();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<PairErrors & { current?: string }>({});
  const [saved, setSaved] = useState(false);
  const [asking, setAsking] = useState(false);
  const [visible, setVisible] = useState(false);
  const show = (on: boolean) => {
    setForm(EMPTY);
    setErrors({});
    setVisible(false);
    if (on) setSaved(false);
    setAsking(on);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found: typeof errors = checkPair(form);
    if (!form.current) found.current = 'auth.required';
    setErrors(found);
    if (Object.keys(found).length) return;
    const body = { current: form.current, new: form.password };
    if (await run('password', async () => open(await api.changePassword(body)))) {
      show(false);
      setSaved(true);
    }
  };
  return (
    <div>
      {desk ? (
        <Line label={t('auth.password')} value={t('settings.passwordHelp')}>
          <Button look="secondary" onClick={() => show(true)}>
            {t('settings.password')}
          </Button>
        </Line>
      ) : (
        <button
          type="button"
          onClick={() => show(true)}
          className="flex min-h-12 w-full items-center justify-between gap-3 text-start font-medium"
        >
          {t('settings.password')}
          <CaretRightIcon size={20} className="text-ink-2 rtl:-scale-x-100" aria-hidden />
        </button>
      )}
      <div role="status">{saved && <Message>{t('settings.passwordSaved')}</Message>}</div>
      {asking && (
        <Dialog title={t('settings.password')} onClose={() => show(false)}>
          <form onSubmit={submit} noValidate className="space-y-4">
            <PasswordField
              shown={visible}
              label={t('settings.current')}
              value={form.current}
              onChange={(current) => setForm({ ...form, current })}
              error={errors.current && t(errors.current)}
            />
            <NewPassword
              onVisible={setVisible}
              label={t('settings.newPassword')}
              value={form}
              onChange={(pair) => setForm({ ...form, ...pair })}
              errors={errors}
              personal={[user?.full_name ?? '', user?.email ?? '']}
            />
            {error && <Message tone="error">{error}</Message>}
            <Button type="submit" size="large" className="w-full" busy={busy !== null}>
              {t('settings.change')}
            </Button>
          </form>
        </Dialog>
      )}
    </div>
  );
}

/** Une information du compte à gauche, ce qu'on peut en faire à droite. */
function Line(props: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2">
      <div className="min-w-0">
        <p className="font-medium">{props.label}</p>
        <p className="text-ink-2 [overflow-wrap:anywhere]">{props.value}</p>
      </div>
      {props.children}
    </div>
  );
}

const PARTS = [
  { id: 'affichage', title: 'settings.display', icon: PaletteIcon },
  { id: 'alertes', title: 'settings.alerts', icon: BellIcon },
  { id: 'compte', title: 'settings.account', icon: UserCircleIcon },
] as const;

/** Sur ordinateur : un menu, et une seule partie à la fois. L'adresse garde la partie ouverte. */
function DeskSettings(props: { user: User; parts: Record<string, ReactNode>; logout: ReactNode }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const part = PARTS.find((x) => x.id === params.get('partie')) ?? PARTS[0];
  const { user } = props;
  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="mb-4 text-2xl">{t('settings.title')}</h1>
      <div className="grid overflow-clip rounded-sheet bg-sheet md:min-h-[32rem] md:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="flex flex-col border-line p-4 max-md:border-b md:border-e">
          <div className="mb-4 flex items-center gap-3 px-2">
            <Avatar id={user.id} name={user.full_name} photoAt={user.photo_at} />
            <div className="min-w-0">
              <p className="leading-snug font-medium">{user.full_name}</p>
              <p className="text-sm text-ink-2">
                {user.specialty ? specialtyName(user.specialty) : t(`staff.role.${user.role}`)}
              </p>
            </div>
          </div>
          <nav aria-label={t('settings.title')} className="flex flex-wrap gap-1 md:flex-col">
            {PARTS.map(({ id, title, icon: Shape }) => {
              const on = id === part.id;
              return (
                <Link
                  key={id}
                  to={`?partie=${id}`}
                  replace
                  aria-current={on ? 'page' : undefined}
                  className={cx(
                    'flex min-h-12 items-center gap-3 rounded-control px-3',
                    on ? 'bg-tint font-medium text-brand-ink' : 'hover:bg-ground',
                  )}
                >
                  <Shape size={22} weight={on ? 'fill' : 'regular'} aria-hidden />
                  {t(title)}
                </Link>
              );
            })}
          </nav>
          <div className="mt-auto ps-3 pt-6">{props.logout}</div>
        </div>
        <section className="p-6 lg:px-10 lg:py-8">
          <h2 className="mb-3 text-xl">{t(part.title)}</h2>
          <div className="divide-y divide-line *:py-4">{props.parts[part.id]}</div>
        </section>
      </div>
    </div>
  );
}

/** Une colonne pour le patient, sur téléphone. `desk` : la page large du cabinet, sur ordinateur. */
export function SettingsPage({ back, desk }: { back: string; desk?: boolean }) {
  const { t, i18n } = useTranslation();
  const prefs = usePrefs();
  const { close, user } = useSession();
  const [blocked, setBlocked] = useState(false);
  const [gps, setGps] = useState<'busy' | LocateError | null>(null);
  const setShares = async (on: boolean) => {
    setGps(null);
    // Hors ligne, la dernière distance n'est plus montrée au bout de 10 minutes.
    if (!on) return void stopSharing().catch(() => {});
    setGps('busy');
    try {
      await locate();
      prefs.set({ shares: user!.id, asked: user!.id });
      setGps(null);
    } catch (e) {
      setGps(e as LocateError);
    }
  };
  const canBanner = 'Notification' in window;

  const setBanner = async (on: boolean) => {
    setBlocked(false);
    if (!on) return prefs.set({ banner: false });
    const ok = (await Notification.requestPermission()) === 'granted';
    prefs.set({ banner: ok });
    setBlocked(!ok);
  };

  const display = (
    <>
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
    </>
  );
  const alerts = (
    <>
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
    </>
  );
  const position = canLocate() && (
    <Block title={t('gps.setting')}>
      <Switch
        label={t('gps.share')}
        help={t('gps.settingHelp')}
        checked={prefs.shares === user?.id}
        onChange={(on) => void setShares(on)}
      />
      <div aria-live="polite">
        {gps === 'busy' && <Message>{t('gps.busy')}</Message>}
        {gps && gps !== 'busy' && <Message tone="error">{t(`gps.${gps}`)}</Message>}
      </div>
    </Block>
  );
  const logout = (
    <Button look="dangerQuiet" icon={SignOutIcon} className="-ms-4" onClick={close}>
      {t('common.logout')}
    </Button>
  );

  if (desk && user)
    return (
      <DeskSettings
        user={user}
        logout={logout}
        parts={{
          affichage: display,
          alertes: alerts,
          compte: (
            <>
              <Line label={t('settings.identity')} value={user.full_name}>
                <Link to="/profil" className={LINK}>
                  {t('settings.toProfile')}
                </Link>
              </Line>
              <Line label={t('auth.email')} value={user.email} />
              <PasswordRow desk />
            </>
          ),
        }}
      />
    );
  return (
    <div className="mx-auto w-full max-w-lg space-y-4 pt-2 pb-6">
      <div>
        <BackButton to={back} />
        <h1 className="text-2xl">{t('settings.title')}</h1>
      </div>
      <Block title={t('settings.display')}>{display}</Block>
      <Block title={t('settings.alerts')}>{alerts}</Block>
      {position}
      <Block title={t('settings.account')}>
        <PasswordRow />
        {logout}
      </Block>
    </div>
  );
}
