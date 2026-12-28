import {
  ArmchairIcon,
  CalendarBlankIcon,
  FlagCheckeredIcon,
  TicketIcon,
  type Icon,
} from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type { Queue } from '../api/client';
import { clock, longDate } from '../lib/time';
import { conditionLook, CRITERIA } from './DayForm';
import { waitingOf } from './parts';

const QUIET = ['NUAGES', 'NORMAUX', 'FLUIDES', 'NORMALE', 'COMPLETE', 'NORMAL'];

/** Les critères du jour, en une ligne : seulement ce qui sort de l'ordinaire. */
export function DayFacts({ queue }: { queue: Queue }) {
  const { t } = useTranslation();
  const { day, tickets, weather } = queue;
  const here = waitingOf(queue).filter((x) => x.arrived_at).length;
  const facts: [Icon, string][] = [
    [CalendarBlankIcon, longDate(day.starts_at)],
    [FlagCheckeredIcon, t('staff.endAt', { time: clock(queue.expected_end_at) })],
    [TicketIcon, t('desk.tickets', { count: tickets.length, max: day.max_tickets })],
  ];
  if (day.seats) facts.push([ArmchairIcon, t('desk.seats', { count: here, max: day.seats })]);
  return (
    <ul className="flex flex-wrap gap-x-2 gap-y-1.5">
      {facts.map(([Shape, label]) => (
        <li key={label} className="flex basis-full items-center gap-2">
          <Shape size={20} className="text-ink-2" aria-hidden />
          {label}
        </li>
      ))}
      {CRITERIA.map(({ key }) => {
        const value = day.conditions[key]!;
        if (QUIET.includes(value)) return null;
        const [, Shape, tone] = conditionLook(key, value);
        return (
          <li
            key={key}
            data-tone={tone}
            className="inline-flex items-center gap-1.5 rounded-control bg-tone-soft px-3 py-1 text-tone-ink"
          >
            <Shape size={20} weight="fill" aria-hidden />
            {t(`day.${key}.${value}`)}
            {key === 'weather' && weather && ` ${Math.round(weather.temperature)}°`}
          </li>
        );
      })}
    </ul>
  );
}
