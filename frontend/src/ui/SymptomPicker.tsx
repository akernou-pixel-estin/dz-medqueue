// Les symptômes les plus courants pour ce médecin et ce motif : on touche, sans rien écrire.
import { CheckIcon, WarningIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type Intensity, type Motif, type Symptom } from '../api/client';
import { symptomName } from '../i18n';
import { Choice, cx } from '.';

export const MAX_SYMPTOMS = 8;
const LEVELS: Intensity[] = ['LEGERE', 'MOYENNE', 'FORTE'];

/** La liste d'une spécialité. Sans réseau, elle reste vide : le texte libre suffit. */
export function useSymptoms(specialty: string | undefined, motif: Motif | null): Symptom[] {
  const [found, setFound] = useState<{ of: string; list: Symptom[] } | null>(null);
  const code = specialty ?? 'GENERALISTE';
  useEffect(() => {
    let stale = false;
    api.symptoms(code).then(
      (list) => !stale && setFound({ of: code, list }),
      () => {},
    );
    return () => void (stale = true);
  }, [code]);
  if (!motif || found?.of !== code) return [];
  const wanted = motif === 'CONTROLE' ? 'CONTROLE' : 'CONSULTATION';
  // Les signes graves viennent en dernier, à part : on ne les touche pas par erreur.
  return found.list
    .filter((s) => s.motif === wanted)
    .sort((a, b) => Number(a.danger) - Number(b.danger));
}

export function SymptomPicker(props: {
  legend: string;
  help?: string;
  options: Symptom[];
  value: string[];
  onChange: (codes: string[]) => void;
}) {
  const { legend, help, options, value, onChange } = props;
  if (!options.length) return null;
  const full = value.length >= MAX_SYMPTOMS;
  return (
    <fieldset>
      <legend className="font-medium">{legend}</legend>
      {help && <p className="text-ink-2">{help}</p>}
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((s) => {
          const on = value.includes(s.code);
          const Shape = on ? CheckIcon : WarningIcon;
          return (
            <button
              key={s.code}
              type="button"
              data-tone={s.danger ? 'alert' : 'brand'}
              aria-pressed={on}
              disabled={full && !on}
              onClick={() => onChange(on ? value.filter((c) => c !== s.code) : [...value, s.code])}
              className={cx(
                'inline-flex min-h-11 items-center gap-2 rounded-control border-2 px-3 text-start leading-tight',
                on
                  ? 'border-tone bg-tone font-medium text-on-tone'
                  : s.danger
                    ? 'border-tone-line bg-sheet text-tone-ink hover:border-tone'
                    : 'border-line bg-sheet hover:border-tone disabled:opacity-60',
              )}
            >
              {(on || s.danger) && (
                <Shape size={18} weight={on ? 'bold' : 'fill'} className="shrink-0" aria-hidden />
              )}
              {symptomName(s)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function IntensityChoice(props: {
  value: Intensity | null;
  onChange: (value: Intensity) => void;
}) {
  const { t } = useTranslation();
  return (
    <Choice
      legend={t('symptom.intensity')}
      inline
      value={props.value}
      onChange={props.onChange}
      options={LEVELS.map((v) => ({ value: v, label: t(`symptom.${v}`) }))}
    />
  );
}
