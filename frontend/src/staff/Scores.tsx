// D'où viennent la gravité et le risque : chaque point a sa raison, écrite à côté.
import { PhoneCallIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Risk, Severity, StaffTicket } from '../api/client';
import { symptomName } from '../i18n';
import { cx } from '../ui';
import { RiskNote, SeverityBars } from './parts';

interface Line {
  key: string;
  label: string;
  note?: string;
  points: number;
}

function Breakdown(props: {
  title: string;
  score: number;
  unit: string;
  tone: string;
  level: ReactNode;
  lines: Line[];
  help: string;
  children?: ReactNode;
}) {
  const { lines } = props;
  const most = Math.max(1, ...lines.map((l) => Math.abs(l.points)));
  return (
    <section data-tone={props.tone} className="rounded-control bg-ground p-3">
      <div className="flex items-end justify-between gap-2">
        <h3>
          {props.title}
          <span className="block text-sm font-normal">{props.level}</span>
        </h3>
        <p className="ltr text-ink-2">
          <span className="tabular text-2xl font-medium text-tone-ink">{props.score}</span>
          {props.unit}
        </p>
      </div>
      {lines.length > 0 && (
        <ul className="mt-2">
          {lines.map((l) => (
            <li
              key={l.key}
              className="grid grid-cols-[1fr_3.5rem_2.5rem] items-center gap-2 py-0.5"
            >
              <span className="leading-snug">
                {l.label}
                {l.note && <span className="block text-sm text-ink-2">{l.note}</span>}
              </span>
              <span className="h-1.5 rounded-full bg-line" aria-hidden>
                <span
                  className={cx('block h-full rounded-full', l.points < 0 ? 'bg-came' : 'bg-tone')}
                  style={{ width: `${(Math.abs(l.points) / most) * 100}%` }}
                />
              </span>
              <span className="ltr tabular text-end font-medium">
                {l.points > 0 ? '+' : l.points < 0 ? '−' : ''}
                {Math.abs(l.points)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {props.children}
      <p className="mt-2 text-sm text-ink-2">{props.help}</p>
    </section>
  );
}

const SEVERITY_TONE = { A_LIRE: 'mute', FAIBLE: 'leaf', MOYENNE: 'sun', FORTE: 'alert' };

export function SeverityScore({ ticket, severity }: { ticket: StaffTicket; severity: Severity }) {
  const { t } = useTranslation();
  const names = new Map(ticket.symptoms.map((s) => [s.code, symptomName(s)]));
  const unread = severity.level === 'A_LIRE';
  return (
    <Breakdown
      title={t('staff.severityTitle')}
      score={severity.score}
      unit="/100"
      tone={SEVERITY_TONE[severity.level]}
      level={<SeverityBars severity={severity} short wordOnly />}
      help={t('staff.severityHelp')}
      lines={severity.reasons.map((r) => ({
        key: r.source + r.code,
        label: names.get(r.code) ?? t(`staff.sign.${r.code}`),
        note: t(`staff.source.${r.source}`),
        points: r.points,
      }))}
    >
      {unread && <p className="mt-2">{t('staff.severityUnknown')}</p>}
    </Breakdown>
  );
}

/** Ce que la secrétaire peut faire, une seule chose à la fois, la plus utile d'abord. */
function advice(risk: Risk) {
  if (risk.level !== 'ELEVE' && risk.level !== 'A_SURVEILLER') return null;
  const codes = new Set(risk.reasons.map((r) => r.code));
  if (codes.has('PAS_PARTI') || codes.has('TROP_LOIN')) return 'LATE';
  if (codes.has('METEO_A_PIED') || codes.has('METEO_AGE')) return 'RIDE';
  if (codes.has('GREVE') || codes.has('PERTURBES') || codes.has('COUPEES')) return 'ROAD';
  return 'CONFIRM';
}

export function RiskScore({ risk }: { risk: Risk }) {
  const { t } = useTranslation();
  const known = risk.level === 'FIABLE' || risk.level === 'NOUVEAU';
  const todo = advice(risk);
  return (
    <Breakdown
      title={t('staff.riskTitle')}
      score={risk.score}
      unit=" %"
      tone={risk.level === 'ELEVE' ? 'alert' : risk.level === 'A_SURVEILLER' ? 'sun' : 'leaf'}
      level={known ? t(`staff.risk.${risk.level}`) : <RiskNote risk={risk} wordOnly />}
      help={t('staff.riskHelp')}
      lines={risk.reasons
        .filter((r) => r.points)
        .map((r) => ({
          key: r.code,
          label: t(`staff.reason.${r.code}`, { value: r.value }),
          points: r.points,
        }))}
    >
      {risk.reasons.some((r) => r.code === 'ARRIVE') && (
        <p className="mt-2">{t('staff.reason.ARRIVE')}</p>
      )}
      {todo && (
        <p className="mt-2 flex gap-2 rounded-control bg-tone-soft p-2.5 font-medium">
          <PhoneCallIcon size={20} className="mt-0.5 shrink-0 text-tone-ink" aria-hidden />
          {t(`staff.todo.${todo}`)}
        </p>
      )}
    </Breakdown>
  );
}
