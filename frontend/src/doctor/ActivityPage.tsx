// « Mon activité » : ce que le médecin se demande sur son propre travail.
// L'attente, les absences et les heures chargées sont dans le bilan de la secrétaire.
import { useTranslation } from 'react-i18next';
import { useErrorText } from '../lib/useAction';
import { PANEL } from '../staff/parts';
import { Advice, Answer, DaysChart, Durations, slowMotif, useReport } from '../staff/ReportPage';
import { cx, Empty, Loading, LoadError } from '../ui';

export function ActivityPage() {
  const { t } = useTranslation();
  const text = useErrorText();
  const { data, error, refresh, head } = useReport();
  const timed = data?.motifs.filter((m) => m.real_minutes !== null) ?? [];
  const seen = timed.reduce((sum, m) => sum + m.served, 0);
  const minutes = timed.reduce((sum, m) => sum + m.served * m.real_minutes!, 0);
  const all = data?.motifs.reduce((sum, m) => sum + m.served, 0) ?? 0;
  const slow = data && slowMotif(data.motifs);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {head(t('report.doctorTitle'))}
      {!data && (error ? <LoadError message={text(error)} onRetry={refresh} /> : <Loading />)}
      {data && data.now.days === 0 && (
        <Empty title={t('report.empty')} help={t('report.emptyHelp')} />
      )}
      {data && data.now.days > 0 && (
        <>
          <div className={cx(PANEL, 'grid md:grid-cols-3 [&_h2]:min-h-0')}>
            <Answer question={t('activity.seen')} value={data.now.served}>
              {t('report.perDay', { count: Math.round(data.now.served / data.now.days) })}
            </Answer>
            <Answer
              question={t('activity.each')}
              value={seen ? Math.round(minutes / seen) : null}
              write={(count) => t('common.min', { count })}
            >
              {t('activity.eachHelp')}
            </Answer>
            <Answer
              question={t('activity.total')}
              value={seen ? minutes : null}
              write={(n) =>
                t('activity.hours', {
                  h: Math.floor(n / 60),
                  m: String(n % 60).padStart(2, '0'),
                })
              }
            >
              {t('activity.totalHelp', { count: Math.round(minutes / data.now.days) })}
            </Answer>
          </div>
          <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
            <section className={cx(PANEL, 'p-6')}>
              <h2 className="mb-4 text-xl">{t('activity.lengths')}</h2>
              <Durations motifs={data.motifs} />
            </section>
            <section className={cx(PANEL, 'p-6')}>
              <h2 className="mb-4 text-xl">{t('activity.why')}</h2>
              <ul className="space-y-5">
                {[...data.motifs]
                  .sort((a, b) => b.served - a.served)
                  .map((m, i) => (
                    <li key={m.motif}>
                      <p className="flex items-baseline justify-between gap-4">
                        <span className="text-lg font-medium">{t(`motif.${m.motif}`)}</span>
                        <span className="tabular flex items-baseline gap-3">
                          <span className="text-xl font-medium">{m.served}</span>
                          <span className="text-ink-2">
                            {Math.round((m.served / Math.max(1, all)) * 100)}&nbsp;%
                          </span>
                        </span>
                      </p>
                      <span className="mt-1 block h-4 rounded-e-[4px] bg-ground" aria-hidden>
                        <span
                          className="grow-along block h-full rounded-e-[4px] bg-tone"
                          style={{
                            width: `${(m.served / Math.max(1, all)) * 100}%`,
                            animationDelay: `${i * 110}ms`,
                          }}
                        />
                      </span>
                    </li>
                  ))}
              </ul>
            </section>
          </div>
          <Advice>
            {slow
              ? t('report.adviceDuration', {
                  motif: t(`motif.${slow.motif}`).toLowerCase(),
                  count: slow.real_minutes!,
                })
              : t('activity.fine')}
          </Advice>
          <section className={cx(PANEL, 'p-6')}>
            <h2 className="mb-3 text-xl">{t('report.dayByDay')}</h2>
            <DaysChart days={data.days} />
          </section>
        </>
      )}
    </div>
  );
}
