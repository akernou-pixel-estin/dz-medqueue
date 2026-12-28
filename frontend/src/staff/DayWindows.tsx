import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type Queue, type StaffTicket } from '../api/client';
import { Button, Dialog, Message } from '../ui';
import { AbsentDialog, DelayDialog } from './dialogs';
import { DayForm } from './DayForm';
import { waitingOf } from './parts';
import type { QueueApi } from './useQueue';

export type Window =
  { kind: 'delay' | 'edit' | 'close' } | { kind: 'absent'; ticket: StaffTicket } | null;

/** Les fenêtres communes à la secrétaire et au médecin : retard, réglages, clôture, absence. */
export function DayWindows(props: {
  queue: Queue;
  desk: QueueApi;
  open: Window;
  onClose: () => void;
  onDayClosed: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { queue, desk, open, onClose } = props;
  const { act, busy, actionError, replace } = desk;
  const { day } = queue;
  if (open?.kind === 'delay')
    return (
      <DelayDialog
        day={day}
        busy={busy}
        error={actionError}
        onClose={onClose}
        onDelay={async (late) => {
          if (await act('delay', () => api.staff.delay(day.id, late))) onClose();
        }}
      />
    );
  if (open?.kind === 'absent')
    return (
      <AbsentDialog
        ticket={open.ticket}
        busy={busy === 'absent'}
        error={actionError}
        onClose={onClose}
        onConfirm={async (excused) => {
          if (await act('absent', () => api.staff.move(open.ticket.id, 'ABSENT', excused)))
            onClose();
        }}
      />
    );
  if (open?.kind === 'close')
    return (
      <Dialog title={t('staff.closeTitle')} onClose={onClose}>
        <p className="mb-4">{t('staff.closeHelp', { count: waitingOf(queue).length })}</p>
        {actionError && <Message tone="error">{actionError}</Message>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button look="quiet" onClick={onClose}>
            {t('common.back')}
          </Button>
          <Button
            look="danger"
            busy={busy === 'close'}
            onClick={async () => {
              if (await act('close', () => api.staff.closeDay(day.id, true))) props.onDayClosed();
            }}
          >
            {t('staff.closeDay')}
          </Button>
        </div>
      </Dialog>
    );
  if (open?.kind === 'edit')
    return (
      <Dialog title={t('staff.settingsTitle')} onClose={onClose} huge>
        <DayForm
          day={day}
          doctors={[day.doctor]}
          onDone={async (changed) => {
            replace({ ...queue, day: changed });
            await desk.refresh();
            onClose();
          }}
        />
      </Dialog>
    );
  return null;
}
