// Le médecin ajuste ce qui dépend de lui : sa fin, sa pause, ses durées, son mot aux patients.
// La météo, les routes et la salle restent à la secrétaire, qui les voit sur place.
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type Day, type Queue } from '../api/client';
import { changesOnly } from '../lib/changes';
import { clock, todayAt } from '../lib/time';
import { useAction } from '../lib/useAction';
import { Button, Check, Dialog, Field, Input, Message, TextArea } from '../ui';

export function AdjustDay(props: {
  day: Day;
  onClose: () => void;
  onSaved: (queue: Queue) => void;
}) {
  const { t } = useTranslation();
  const { day } = props;
  const { run, busy, error } = useAction();
  const [form, setForm] = useState({
    end: day.ends_at ? clock(day.ends_at) : '',
    pauseAt: day.pause_at ? clock(day.pause_at) : '12:30',
    pause: String(day.pause_minutes ?? 45),
    control: String(day.control_minutes),
    consultation: String(day.consultation_minutes),
    emergency: String(day.emergency_minutes),
    max: String(day.max_tickets),
    note: day.note ?? '',
  });
  const [pausing, setPausing] = useState(Boolean(day.pause_at));
  const [bad, setBad] = useState(false);

  const shared = {
    ends_at: form.end ? todayAt(form.end) : null,
    pause_at: pausing ? todayAt(form.pauseAt) : null,
    pause_minutes: pausing ? Number(form.pause) : null,
    control_minutes: Number(form.control),
    consultation_minutes: Number(form.consultation),
    emergency_minutes: Number(form.emergency),
    max_tickets: Number(form.max),
    note: form.note.trim() || null,
  };
  const [opened] = useState(shared);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const wrong = Boolean(form.end && form.end <= clock(day.starts_at));
    setBad(wrong);
    if (wrong) return;
    void run('save', async () => {
      props.onSaved(await api.staff.updateDay(day.id, changesOnly(opened, shared)));
    });
  };
  const field = (name: keyof typeof form, label: string, limits?: [number, number]) => (
    <Field label={t(label)}>
      {(p) => (
        <Input
          {...p}
          type={limits ? 'number' : 'time'}
          inputMode={limits ? 'numeric' : undefined}
          dir="ltr"
          required={name !== 'end'}
          min={limits?.[0]}
          max={limits?.[1]}
          value={form[name]}
          onChange={(e) => setForm({ ...form, [name]: e.target.value })}
        />
      )}
    </Field>
  );
  return (
    <Dialog title={t('doc.adjustTitle')} onClose={props.onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          {field('end', 'day.end')}
          {field('max', 'staff.maxTickets', [1, 200])}
          {field('control', 'staff.durControl', [5, 120])}
          {field('consultation', 'staff.durConsult', [5, 120])}
          {field('emergency', 'staff.durUrgence', [5, 120])}
        </div>
        {bad && <Message tone="error">{t('day.badEnd')}</Message>}
        <Check label={t('day.pause')} checked={pausing} onChange={setPausing} />
        {pausing && (
          <div className="grid grid-cols-2 gap-4">
            {field('pauseAt', 'day.pauseAt')}
            {field('pause', 'day.pauseMinutes', [5, 180])}
          </div>
        )}
        <Field label={t('day.note')} optional>
          {(p) => (
            <TextArea
              {...p}
              dir="auto"
              rows={2}
              maxLength={200}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          )}
        </Field>
        <p className="text-ink-2">{t('day.saveHelp')}</p>
        {error && <Message tone="error">{error}</Message>}
        <Button type="submit" size="large" className="w-full" busy={busy === 'save'}>
          {t('day.save')}
        </Button>
      </form>
    </Dialog>
  );
}
