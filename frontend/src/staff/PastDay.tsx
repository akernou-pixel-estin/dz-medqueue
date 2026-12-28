import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type Day } from '../api/client';
import { useSession } from '../auth/session';
import { longDate, todayAt } from '../lib/time';
import { useAction } from '../lib/useAction';
import { Button, Dialog, Message } from '../ui';

/** Une journée oubliée la veille se voit tout de suite, avec la seule action utile. */
export function PastDay({ day, onClosed }: { day: Day; onClosed: () => void }) {
  const { t } = useTranslation();
  const { run, busy, error } = useAction();
  const isDoctor = useSession((s) => s.user?.role === 'MEDECIN');
  const [asking, setAsking] = useState(false);
  if (day.day >= todayAt('00:00').slice(0, 10)) return null;
  const close = async () => {
    if (await run('close', () => api.staff.closeDay(day.id, true))) onClosed();
  };
  return (
    <section
      data-tone="alert"
      className="flex flex-wrap items-center gap-3 rounded-sheet bg-tone-soft px-5 py-4"
    >
      <div className="min-w-48 flex-1">
        <h2 className="text-lg text-tone-ink">
          {t('staff.pastDay', { date: longDate(day.starts_at) })}
        </h2>
        <p>{t(isDoctor ? 'doc.pastDayHelp' : 'staff.pastDayHelp')}</p>
      </div>
      {!isDoctor && (
        <Button look="danger" onClick={() => setAsking(true)}>
          {t('staff.closeDay')}
        </Button>
      )}
      {asking && (
        <Dialog title={t('staff.closeTitle')} onClose={() => setAsking(false)}>
          <p className="mb-4">{t('staff.pastCloseHelp')}</p>
          {error && <Message tone="error">{error}</Message>}
          <Button look="danger" className="mt-2" busy={busy === 'close'} onClick={close}>
            {t('staff.closeDay')}
          </Button>
        </Dialog>
      )}
    </section>
  );
}
