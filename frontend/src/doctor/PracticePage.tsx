// « Mon cabinet » : l'adresse que voient les patients, et les secrétaires qui aident.
import { MapPinIcon, PencilSimpleIcon } from '@phosphor-icons/react';
import { lazy, Suspense, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type User } from '../api/client';
import { cleanPhone, PHONE, PlaceField } from '../auth/fields';
import { useSession } from '../auth/session';
import { placeName } from '../i18n';
import { useAction } from '../lib/useAction';
import { PANEL } from '../staff/parts';
import { PhoneLink } from '../ui/PhoneLink';
import { WeekBoard } from '../staff/WeekPage';
import { Secretaries } from '../staff/TeamPage';
import { Button, cx, Field, Input, Message } from '../ui';

const PointMap = lazy(() => import('../ui/PointMap'));

function PracticeForm({ practice, onDone }: { practice: Practice; onDone: () => void }) {
  const { t } = useTranslation();
  const setUser = useSession((s) => s.setUser);
  const { run, busy, error } = useAction();
  const [form, setForm] = useState({
    name: practice.name,
    address: practice.address,
    phone: practice.phone ?? '',
  });
  const [commune, setCommune] = useState<Practice['commune'] | null>(practice.commune);
  const [pin, setPin] = useState({
    latitude: practice.latitude,
    longitude: practice.longitude,
  });
  const [bad, setBad] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const phone = cleanPhone(form.phone);
    const wrong = !PHONE.test(phone) || !commune;
    setBad(wrong);
    if (wrong) return;
    const saved = await run('save', async () =>
      setUser(await api.updatePractice({ ...form, phone, commune_id: commune.id, ...pin })),
    );
    if (saved) onDone();
  };
  const field = (name: keyof typeof form, label: string) => (
    <Field
      label={t(label)}
      error={
        bad && name === 'phone' && !PHONE.test(cleanPhone(form.phone)) ? t('auth.badPhone') : null
      }
    >
      {(p) => (
        <Input
          {...p}
          required
          type={name === 'phone' ? 'tel' : 'text'}
          dir={name === 'phone' ? 'ltr' : 'auto'}
          minLength={name === 'phone' ? undefined : 3}
          maxLength={name === 'address' ? 200 : 120}
          value={form[name]}
          onChange={(e) => setForm({ ...form, [name]: e.target.value })}
        />
      )}
    </Field>
  );
  return (
    <form onSubmit={submit} className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-4">
        {field('name', 'door.practice')}
        {field('phone', 'door.practicePhone')}
        <PlaceField
          required
          value={commune}
          error={bad && !commune ? t('auth.required') : null}
          onChange={(c) => {
            setCommune(c);
            if (c) setPin({ latitude: c.latitude, longitude: c.longitude });
          }}
        />
        {field('address', 'door.address')}
      </div>
      <div>
        <p className="mb-1 font-medium">{t('auth.pin')}</p>
        <Suspense fallback={<div className="h-64 rounded-control bg-tint" />}>
          <PointMap at={pin} onMove={setPin} />
        </Suspense>
        <p className="mt-2 text-sm text-ink-2">{t('auth.pinHelp')}</p>
      </div>
      {error && <Message tone="error">{error}</Message>}
      <div className="flex gap-2 lg:col-span-2">
        <Button type="submit" busy={busy === 'save'}>
          {t('common.save')}
        </Button>
        <Button look="quiet" onClick={onDone}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
type Practice = NonNullable<User['practice']>;

export function PracticePage() {
  const { t } = useTranslation();
  const practice = useSession((s) => s.user?.practice);
  const phone = useSession((s) => s.user?.phone);
  const id = useSession((s) => s.user?.id);
  const [editing, setEditing] = useState(false);
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <h1 className="text-2xl">{t('doc.navPractice')}</h1>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {/* Les secrétaires d'abord : ce sont elles qui tiennent les journées. */}
        <Secretaries className={cx(editing && 'lg:col-span-2')} />
        {practice && (
          <section className={cx(PANEL, 'p-5', editing ? 'lg:col-span-2' : 'lg:h-full')}>
            {editing ? (
              <PracticeForm practice={practice} onDone={() => setEditing(false)} />
            ) : (
              <div className="flex flex-wrap items-start gap-4">
                <div className="min-w-64 flex-1">
                  <h2 className="text-xl">{practice.name}</h2>
                  <p className="mt-2 flex items-center gap-2">
                    <MapPinIcon size={22} className="shrink-0" aria-hidden />
                    {practice.address}
                    {t('common.sep')}
                    {placeName(practice.commune)}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <PhoneLink owner="cabinet" phone={practice.phone} name={practice.name} />
                    <PhoneLink owner="doctor" phone={phone} name={t('phone.yours')} />
                  </div>
                  <p className="mt-2 text-ink-2">{t('doc.practiceHelp')}</p>
                </div>
                <Button look="secondary" icon={PencilSimpleIcon} onClick={() => setEditing(true)}>
                  {t('common.edit')}
                </Button>
              </div>
            )}
          </section>
        )}
      </div>
      {id && (
        <section>
          <h2 className="text-2xl">{t('week.mine')}</h2>
          <p className="mb-3 text-ink-2">{t('week.mineLead')}</p>
          <WeekBoard doctorId={id} desk={false} />
        </section>
      )}
    </div>
  );
}
