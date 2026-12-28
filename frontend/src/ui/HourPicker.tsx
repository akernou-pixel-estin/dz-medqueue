// Choisir un jour, puis une heure. Le même geste pour le patient et pour la secrétaire au téléphone.
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Agenda } from '../api/client';
import { clock, dayNumber, dayOf, dayWord, span, weekdayOf } from '../lib/time';
import { Check, cx, Message } from './index';

const PARTS = [
  { name: 'agenda.morning', from: 0, to: 12 },
  { name: 'agenda.afternoon', from: 12, to: 17 },
  { name: 'agenda.evening', from: 17, to: 24 },
];

type Day = Agenda['days'][number];
const isOpen = (d: Day) => d.times.length + d.near_times.length > 0;

export function HourPicker(props: {
  agenda: Agenda;
  value: string | null;
  onChange: (at: string | null) => void;
}) {
  const { t } = useTranslation();
  const { agenda, value, onChange } = props;
  const [asked, setAsked] = useState<string | null>(value && dayOf(value));
  const [near, setNear] = useState(false); // déjà près du cabinet : le trajet ne compte plus
  // Sans choix, le premier jour où il reste une heure.
  const day =
    agenda.days.find((d) => d.day === asked && isOpen(d)) ??
    agenda.days.find((d) => d.times.length > 0) ??
    agenda.days.find(isOpen);
  const hours = day ? (near ? [...day.near_times, ...day.times] : day.times) : [];
  const travel = agenda.travel_minutes;

  return (
    <div className="space-y-5">
      <div role="group" aria-label={t('agenda.day')} className="grid grid-cols-4 gap-2">
        {agenda.days.map((d) => {
          const on = d.day === day?.day;
          const open = isOpen(d);
          const state = d.times.length
            ? t('agenda.free', { count: d.times.length })
            : open
              ? t('agenda.open')
              : d.taken
                ? t('agenda.taken')
                : t(d.status === 'FERME' ? 'agenda.closed' : 'agenda.full');
          return (
            <button
              key={d.day}
              type="button"
              disabled={!open}
              aria-pressed={on}
              onClick={() => {
                setAsked(d.day);
                onChange(null);
              }}
              className={cx(
                'flex min-h-22 flex-col items-center justify-center rounded-control px-0.5 py-1.5 text-center leading-tight',
                on && 'glossy bg-brand text-on-brand',
                open && !on && 'border-2 border-line bg-sheet hover:border-brand',
                !open && 'cursor-not-allowed bg-tint text-ink-2',
              )}
            >
              <span className="sr-only">{weekdayOf(d.day, 'long')} </span>
              <span className="text-sm" aria-hidden>
                {weekdayOf(d.day, 'short')}
              </span>
              <span className={cx('tabular text-2xl', open && 'font-medium')}>
                {dayNumber(d.day)}
              </span>
              <span className="text-sm">{state}</span>
            </button>
          );
        })}
      </div>
      {day && (
        <section aria-live="polite">
          <h2 className="mb-2 text-lg first-letter:uppercase">{dayWord(t, day.day)}</h2>
          {day.times.length > 0 && day.day === agenda.days[0]!.day && travel !== null && (
            <div className="mb-3">
              <Message>{t('agenda.travel', { count: travel })}</Message>
            </div>
          )}
          {day.times.length === 0 && (
            <div className="mb-3">
              <Message tone="you">
                {travel === null
                  ? t('agenda.farUnknown')
                  : t('agenda.far', { time: span(t, travel) })}
              </Message>
            </div>
          )}
          {day.near_times.length > 0 && (
            <div className="mb-3">
              <Check
                label={t('agenda.near')}
                checked={near}
                onChange={(on) => {
                  setNear(on);
                  if (!on && value && day.near_times.includes(value)) onChange(null);
                }}
              />
            </div>
          )}
          <div className="space-y-4">
            {PARTS.map(({ name, from, to }) => {
              const times = hours.filter((at) => {
                const hour = Number(clock(at).slice(0, 2));
                return hour >= from && hour < to;
              });
              return (
                times.length > 0 && (
                  <div key={name} role="group" aria-label={t(name)}>
                    <p className="mb-1.5 text-ink-2">{t(name)}</p>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-2">
                      {times.map((at) => (
                        <button
                          key={at}
                          type="button"
                          aria-pressed={at === value}
                          onClick={() => onChange(at)}
                          className={cx(
                            'ltr tabular min-h-12 rounded-control text-lg font-medium',
                            at === value
                              ? 'bg-mint text-on-mint'
                              : 'border-2 border-line bg-sheet hover:border-brand',
                          )}
                        >
                          <time dateTime={at}>{clock(at)}</time>
                        </button>
                      ))}
                    </div>
                  </div>
                )
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

/** « jeudi 24 décembre, 09:20 », ou « Aujourd'hui, 09:20 ». */
export function ChosenHour({ at, className }: { at: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <time dateTime={at} className={cx('inline-block first-letter:uppercase', className)}>
      {dayWord(t, dayOf(at))}
      {t('common.sep')}
      <span className="ltr tabular font-medium">{clock(at)}</span>
    </time>
  );
}
