// Qui travaille avec qui. La secrétaire cherche son médecin ; le médecin accepte ou refuse.
import {
  ChatTextIcon,
  ClockIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  SealCheckIcon,
  UserMinusIcon,
} from '@phosphor-icons/react';
import { useDeferredValue, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type DirectoryDoctor, type TeamLink } from '../api/client';
import { placeName, specialtyName } from '../i18n';
import { useAction, useErrorText } from '../lib/useAction';
import { usePoll } from '../lib/usePoll';
import { Button, cx, Dialog, Input, Loading, LoadError, Message } from '../ui';
import { Avatar } from '../ui/Avatar';
import { PhoneLink } from '../ui/PhoneLink';
import { FamilyIcon } from '../ui/tones';
import { SendMessage } from './notices';
import { PANEL } from './parts';

function DoctorLine(props: { doctor: DirectoryDoctor; busy: boolean; onAsk: () => void }) {
  const { t } = useTranslation();
  const { doctor, busy, onAsk } = props;
  const { specialty, practice, link } = doctor;
  return (
    <li
      data-tone={specialty?.family}
      className={cx(PANEL, 'flex flex-wrap items-center gap-4 p-4')}
    >
      <Avatar
        id={doctor.id}
        name={doctor.full_name}
        photoAt={doctor.photo_at}
        tone={specialty?.family}
      />
      <div className="min-w-56 flex-1">
        <h3 className="flex items-center gap-1.5 text-lg">
          {doctor.full_name}
          {doctor.verified && (
            <SealCheckIcon
              size={20}
              weight="fill"
              className="text-tone-ink"
              aria-label={t('profile.verified')}
            />
          )}
        </h3>
        {specialty && (
          <p className="inline-flex items-center gap-1.5 rounded-chip bg-tone-soft px-2 text-tone-ink">
            <FamilyIcon family={specialty?.family} code={specialty?.code} size={18} />
            {specialtyName(specialty)}
          </p>
        )}
        <p className="mt-1 flex items-center gap-1 text-ink-2">
          <MapPinIcon size={18} className="shrink-0" aria-hidden />
          {[practice.name, practice.address, placeName(practice.commune)].join(t('common.sep'))}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <PhoneLink owner="cabinet" phone={practice.phone} name={practice.name} />
          <PhoneLink owner="doctor" phone={doctor.phone} name={doctor.full_name} />
        </div>
      </div>
      {link === 'EN_ATTENTE' || link === 'ACCEPTE' ? (
        <p className="font-medium">{t(`team.${link}`)}</p>
      ) : (
        <Button look="secondary" busy={busy} onClick={onAsk}>
          {t('team.ask')}
        </Button>
      )}
    </li>
  );
}

/** L'annuaire des médecins inscrits. */
function Directory({ onLinked }: { onLinked: (links: TeamLink[]) => void }) {
  const { t } = useTranslation();
  const { run, busy, error } = useAction();
  const [search, setSearch] = useState('');
  const asked = useDeferredValue(search.trim());
  const [found, setFound] = useState<DirectoryDoctor[] | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      api.staff.directory(asked).then(
        // Déjà affichés au-dessus : inutile de les répéter.
        (list) => !stale && setFound(list.filter((d) => d.link !== 'ACCEPTE')),
        () => {},
      );
    }, 200);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked, version]);
  return (
    <section>
      <h2 className="text-xl">{t('team.find')}</h2>
      <p className="mb-3 text-ink-2">{t('team.findHelp')}</p>
      <div className="relative mb-4">
        <MagnifyingGlassIcon
          size={24}
          className="pointer-events-none absolute start-4 top-4 text-brand-ink"
          aria-hidden
        />
        <Input
          type="search"
          dir="auto"
          autoComplete="off"
          className="min-h-14 ps-13"
          aria-label={t('team.search')}
          placeholder={t('team.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {error && <Message tone="error">{error}</Message>}
      {!found && <Loading />}
      {found?.length === 0 && (
        <p className={cx(PANEL, 'p-6')}>
          <span className="block text-lg font-medium">{t('team.none')}</span>
          {t('team.noneHelp')}
        </p>
      )}
      <ul className="space-y-3">
        {found?.map((d) => (
          <DoctorLine
            key={d.id}
            doctor={d}
            busy={busy === `ask-${d.id}`}
            onAsk={() =>
              void run(`ask-${d.id}`, async () => {
                onLinked(await api.staff.askLink(d.id));
                setVersion((v) => v + 1);
              })
            }
          />
        ))}
      </ul>
    </section>
  );
}

/** Rompre le lien coupe l'accès tout de suite : on demande avant. */
function LeaveDialog(props: {
  link: TeamLink;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      title={t('team.removeTitle', { name: props.link.person.full_name })}
      onClose={props.onClose}
    >
      <p className="mb-4">{t('team.removeHelp')}</p>
      {props.error && <Message tone="error">{props.error}</Message>}
      <div className="flex justify-end gap-2">
        <Button look="quiet" onClick={props.onClose}>
          {t('common.cancel')}
        </Button>
        <Button look="danger" busy={props.busy} onClick={props.onLeave}>
          {t('team.remove')}
        </Button>
      </div>
    </Dialog>
  );
}

/** Chez le médecin : ses secrétaires, une ligne chacune. Écrire s'ouvre à la demande. */
export function Secretaries({ className }: { className?: string }) {
  const { t } = useTranslation();
  const text = useErrorText();
  const { data: links, error: loadError, refresh, replace } = usePoll(api.staff.links, 8000, 'l');
  const { run, busy, error } = useAction();
  const [leaving, setLeaving] = useState<TeamLink | null>(null);
  const [writing, setWriting] = useState<number | null>(null);
  const answer = (link: TeamLink, accept: boolean) =>
    run(`${accept}-${link.id}`, async () => replace(await api.staff.answerLink(link.id, accept)));
  return (
    <section className={cx(PANEL, 'p-5', className)}>
      <h2 className="text-xl">{t('team.doctorTitle')}</h2>
      {error && !leaving && <Message tone="error">{error}</Message>}
      {!links &&
        (loadError ? (
          <LoadError message={text(loadError)} onRetry={refresh} />
        ) : (
          <Loading lines={2} />
        ))}
      {links?.length === 0 && <p className="mt-2 text-ink-2">{t('team.noSecretary')}</p>}
      <ul className="mt-1">
        {links?.map((link) => {
          const { person, status } = link;
          const label = t('desk.write', { name: person.full_name });
          return (
            <li key={link.id} className="border-t border-line py-2 first:border-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Avatar id={person.id} name={person.full_name} photoAt={person.photo_at} />
                <div className="min-w-36 flex-1">
                  <h3 className="leading-tight">{person.full_name}</h3>
                  {person.phone && (
                    <a href={`tel:${person.phone}`} className="ltr tabular text-ink-2 underline">
                      {person.phone}
                    </a>
                  )}
                </div>
                {status === 'ACCEPTE' ? (
                  <>
                    <Button
                      look="quiet"
                      size="compact"
                      icon={ChatTextIcon}
                      aria-expanded={writing === link.id}
                      aria-label={label}
                      onClick={() => setWriting(writing === link.id ? null : link.id)}
                    >
                      {t('team.write')}
                    </Button>
                    <button
                      type="button"
                      data-tone="alert"
                      title={t('team.remove')}
                      aria-label={`${t('team.remove')}${t('common.sep')}${person.full_name}`}
                      onClick={() => setLeaving(link)}
                      className="grid size-11 place-items-center rounded-control text-tone-ink hover:bg-tone-soft"
                    >
                      <UserMinusIcon size={22} aria-hidden />
                    </button>
                  </>
                ) : (
                  status === 'REFUSE' && <span className="text-ink-2">{t('team.REFUSE')}</span>
                )}
              </div>
              {status === 'EN_ATTENTE' && (
                <div data-tone="mint" className="mt-2 rounded-control bg-tone-soft p-3">
                  <p>{t('team.askedYou')}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button
                      busy={busy === `true-${link.id}`}
                      onClick={() => void answer(link, true)}
                    >
                      {t('team.accept')}
                    </Button>
                    <Button
                      look="dangerQuiet"
                      busy={busy === `false-${link.id}`}
                      onClick={() => void answer(link, false)}
                    >
                      {t('team.refuse')}
                    </Button>
                  </div>
                </div>
              )}
              {writing === link.id && (
                <div className="mt-2">
                  <SendMessage label={label} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {leaving && (
        <LeaveDialog
          link={leaving}
          busy={busy === 'remove'}
          error={error}
          onClose={() => setLeaving(null)}
          onLeave={() =>
            void run('remove', async () => {
              replace(await api.staff.removeLink(leaving.id));
              setLeaving(null);
            })
          }
        />
      )}
    </section>
  );
}

/** Chez la secrétaire : ses médecins, puis l'annuaire pour en trouver un autre. */
export function TeamPage() {
  const { t } = useTranslation();
  const text = useErrorText();
  const { data: links, error: loadError, refresh, replace } = usePoll(api.staff.links, 8000, 'l');
  const { run, busy, error } = useAction();
  const [changed, setChanged] = useState(0); // l'annuaire relit l'état des demandes
  const [leaving, setLeaving] = useState<TeamLink | null>(null);
  if (!links)
    return loadError ? <LoadError message={text(loadError)} onRetry={refresh} /> : <Loading />;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl">{t('team.title')}</h1>
        <p className="text-lg text-ink-2">{t('team.intro')}</p>
      </div>
      {error && !leaving && <Message tone="error">{error}</Message>}
      <ul className="space-y-3">
        {links.map((link) => {
          const { person, status } = link;
          const waiting = status === 'EN_ATTENTE';
          const linked = status === 'ACCEPTE';
          return (
            <li
              key={link.id}
              data-tone={waiting ? 'mint' : linked ? 'leaf' : 'alert'}
              className={cx(PANEL, 'space-y-3 p-5')}
            >
              <div className="flex flex-wrap items-center gap-4">
                <Avatar
                  id={person.id}
                  name={person.full_name}
                  photoAt={person.photo_at}
                  tone={person.specialty?.family}
                />
                <div className="min-w-48 flex-1">
                  <h2 className="text-lg">{person.full_name}</h2>
                  <p className="text-ink-2">
                    {person.specialty
                      ? specialtyName(person.specialty)
                      : t('staff.role.SECRETAIRE')}
                    {person.practice && `${t('common.sep')}${person.practice.name}`}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 rounded-chip bg-tone px-2 py-0.5 font-medium text-on-tone">
                  {waiting && <ClockIcon size={18} aria-hidden />}
                  {t(`team.${status}`)}
                </span>
                <div className="flex flex-wrap gap-2">
                  <PhoneLink
                    owner="cabinet"
                    phone={person.practice?.phone}
                    name={person.practice?.name}
                  />
                  <PhoneLink owner="doctor" phone={person.phone} name={person.full_name} />
                </div>
              </div>
              {!linked && (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="min-w-56 flex-1">
                    {t(waiting ? 'team.waitHelp' : 'team.refusedHelp', { name: person.full_name })}
                  </p>
                  <Button
                    look="dangerQuiet"
                    busy={busy === `drop-${link.id}`}
                    onClick={() =>
                      void run(`drop-${link.id}`, async () => {
                        replace(await api.staff.removeLink(link.id));
                        setChanged((n) => n + 1);
                      })
                    }
                  >
                    {t(waiting ? 'team.withdraw' : 'team.clear')}
                  </Button>
                </div>
              )}
              {linked && (
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-72 flex-1">
                    <SendMessage
                      doctorId={person.id}
                      label={t('desk.write', { name: person.full_name })}
                    />
                  </div>
                  <Button look="dangerQuiet" onClick={() => setLeaving(link)}>
                    {t('team.remove')}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <Directory key={changed} onLinked={replace} />
      {leaving && (
        <LeaveDialog
          link={leaving}
          busy={busy === 'remove'}
          error={error}
          onClose={() => setLeaving(null)}
          onLeave={() =>
            void run('remove', async () => {
              replace(await api.staff.removeLink(leaving.id));
              setLeaving(null);
            })
          }
        />
      )}
    </div>
  );
}
