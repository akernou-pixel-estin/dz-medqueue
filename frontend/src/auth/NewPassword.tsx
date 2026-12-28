// Nouveau mot de passe : les règles se cochent pendant la frappe, puis on le tape une seconde fois.
import { CheckIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { followsRules, PASSWORD_RULES, passwordStrength } from '../lib/password';
import { Check, cx, Field, Input } from '../ui';

export interface PasswordPair {
  password: string;
  again: string;
}
export type PairErrors = Partial<Record<keyof PasswordPair, string>>;

/** Clés de traduction des erreurs. Vide : tout est bon. */
export function checkPair({ password, again }: PasswordPair): PairErrors {
  if (!followsRules(password)) return { password: 'auth.badPassword' };
  return password === again ? {} : { again: 'auth.notSame' };
}

const LEVELS = [
  { word: '', tone: 'mute' },
  { word: 'auth.strength.weak', tone: 'alert' },
  { word: 'auth.strength.fair', tone: 'sun' },
  { word: 'auth.strength.good', tone: 'leaf' },
  { word: 'auth.strength.great', tone: 'leaf' },
];

export function NewPassword(props: {
  value: PasswordPair;
  onChange: (value: PasswordPair) => void;
  errors: PairErrors;
  label?: string;
  /** Nom, email : un mot de passe qui les contient se devine. */
  personal?: string[];
  /** Prévient quand on affiche ou cache, pour un autre champ de la même fenêtre. */
  onVisible?: (on: boolean) => void;
}) {
  const { t } = useTranslation();
  const { value, onChange, errors } = props;
  const [visible, setVisible] = useState(false);
  const { level, guessable } = passwordStrength(value.password, props.personal);
  const { word, tone } = LEVELS[level]!;
  const same = value.again !== '' && value.again === value.password;
  const input = (name: keyof PasswordPair, label: string) => (
    <Field label={label} error={errors[name] && t(errors[name])}>
      {(p) => (
        <Input
          {...p}
          type={visible ? 'text' : 'password'}
          dir="ltr"
          maxLength={128}
          autoComplete="new-password"
          value={value[name]}
          onChange={(e) => onChange({ ...value, [name]: e.target.value })}
        />
      )}
    </Field>
  );
  return (
    <div className="space-y-3">
      <div>
        {input('password', props.label ?? t('auth.password'))}
        <div data-tone={tone} className="mt-2 flex min-h-6 items-center gap-3">
          <span className="h-2 flex-1 overflow-hidden rounded-full bg-line" aria-hidden>
            <span
              className="block h-full rounded-full bg-tone transition-[width,background-color] duration-300"
              style={{ width: `${level * 25}%` }}
            />
          </span>
          <span
            role="status"
            className={cx('text-end text-sm', level ? 'font-medium text-tone-ink' : 'text-ink-2')}
          >
            {t(word || 'auth.strength.empty')}
          </span>
        </div>
        <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
          {PASSWORD_RULES.map(({ code, sign, ok }) => {
            const done = ok(value.password);
            return (
              <li key={code} data-tone="leaf" className="flex items-center gap-2">
                <span
                  className={cx(
                    'grid h-7 min-w-7 place-items-center rounded-full border-2 px-1 font-medium transition-colors',
                    done ? 'border-tone bg-tone text-on-tone' : 'border-line bg-sheet text-ink-2',
                  )}
                  aria-hidden
                >
                  {done ? <CheckIcon size={16} weight="bold" className="pop" /> : sign}
                </span>
                {t(`auth.rule.${code}`)}
                <span className="sr-only">{t(done ? 'auth.rule.done' : 'auth.rule.missing')}</span>
              </li>
            );
          })}
        </ul>
        {guessable && level < 3 && (
          <p className="arrive mt-2 text-sm text-ink-2">{t('auth.guessable')}</p>
        )}
      </div>
      <div>
        {input('again', t('auth.again'))}
        {same && (
          <p data-tone="leaf" className="mt-1 flex items-center gap-1 text-sm text-tone-ink">
            <CheckIcon size={16} weight="bold" className="pop" aria-hidden />
            {t('auth.same')}
          </p>
        )}
      </div>
      <Check
        label={t('auth.showPassword')}
        checked={visible}
        onChange={(on) => {
          setVisible(on);
          props.onVisible?.(on);
        }}
      />
    </div>
  );
}
