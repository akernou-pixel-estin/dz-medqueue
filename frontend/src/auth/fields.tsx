// Champs communs aux inscriptions et au profil.
import { MagnifyingGlassIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type Commune, type Specialty, type Wilaya } from '../api/client';
import { placeName, specialtyName } from '../i18n';
import { plain } from '../lib/text';
import { useErrorText } from '../lib/useAction';
import { Button, Check, cx, Field, Input, Message, Select } from '../ui';
import { FAMILIES, FamilyIcon } from '../ui/tones';
import { checkPair, NewPassword, type PasswordPair } from './NewPassword';

export const PHONE = /^(0|\+213)[2-7][0-9]{7,8}$/;
export const EMAIL = /^\S+@\S+\.\S+$/;
export const cleanPhone = (text: string) => text.replace(/[\s.-]/g, '');

export interface Person extends PasswordPair {
  first_name: string;
  last_name: string;
  phone: string;
  email: string;
}
/** L'âge sert à la gravité et au risque : la date de naissance est demandée au patient. */
const today = () => new Date().toISOString().slice(0, 10);
export const goodBirth = (date: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= '1900-01-01' && date <= today();

export function BirthField(props: {
  value: string;
  onChange: (value: string) => void;
  error?: string | null;
}) {
  const { t } = useTranslation();
  return (
    <Field label={t('auth.birth')} hint={t('auth.birthHint')} error={props.error}>
      {(p) => (
        <Input
          {...p}
          type="date"
          autoComplete="bday"
          min="1900-01-01"
          max={today()}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
    </Field>
  );
}
export const NOBODY: Person = {
  first_name: '',
  last_name: '',
  phone: '',
  email: '',
  password: '',
  again: '',
};

/** Clés de traduction des erreurs, par champ. Vide : tout est bon. */
export function checkPerson(p: Person) {
  const found: Partial<Record<keyof Person, string>> = {};
  if (!p.first_name.trim()) found.first_name = 'auth.required';
  if (!p.last_name.trim()) found.last_name = 'auth.required';
  if (!PHONE.test(cleanPhone(p.phone))) found.phone = 'auth.badPhone';
  if (!EMAIL.test(p.email.trim())) found.email = 'auth.badEmail';
  return { ...found, ...checkPair(p) };
}
/** Ce qui part au serveur : la confirmation reste ici. */
export const cleanPerson = (p: Person) => ({
  password: p.password,
  first_name: p.first_name.trim(),
  last_name: p.last_name.trim(),
  email: p.email.trim(),
  phone: cleanPhone(p.phone),
});

export function PasswordField(props: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  error?: string | null;
  /** Réglé par un autre champ : pas de case ici. */
  shown?: boolean;
}) {
  const { t } = useTranslation();
  const [mine, setMine] = useState(false);
  const visible = props.shown ?? mine;
  return (
    <div>
      <Field label={props.label ?? t('auth.password')} error={props.error}>
        {(p) => (
          <Input
            {...p}
            type={visible ? 'text' : 'password'}
            dir="ltr"
            autoComplete="current-password"
            value={props.value}
            onChange={(e) => props.onChange(e.target.value)}
          />
        )}
      </Field>
      {props.shown === undefined && (
        <Check label={t('auth.showPassword')} checked={mine} onChange={setMine} />
      )}
    </div>
  );
}

export function PersonFields(props: {
  value: Person;
  errors: Partial<Record<keyof Person, string>>;
  onChange: (value: Person) => void;
  /** Dit qui verra ce numéro. */
  phoneHint?: string;
}) {
  const { t } = useTranslation();
  const { value, errors, onChange } = props;
  const field = (
    name: Exclude<keyof Person, keyof PasswordPair>,
    label: string,
    autoComplete: string,
    hint?: string,
  ) => (
    <Field label={t(label)} hint={hint && t(hint)} error={errors[name] && t(errors[name])}>
      {(p) => (
        <Input
          {...p}
          type={name === 'phone' ? 'tel' : name === 'email' ? 'email' : 'text'}
          dir={name.endsWith('_name') ? 'auto' : 'ltr'}
          maxLength={name.endsWith('_name') ? 60 : 200}
          autoComplete={autoComplete}
          value={value[name]}
          onChange={(e) => onChange({ ...value, [name]: e.target.value })}
        />
      )}
    </Field>
  );
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {field('first_name', 'auth.firstName', 'given-name')}
        {field('last_name', 'auth.lastName', 'family-name')}
      </div>
      {field('phone', 'auth.phone', 'tel', props.phoneHint ?? 'auth.phoneHint')}
      {field('email', 'auth.email', 'username')}
      <NewPassword
        value={value}
        onChange={(pair) => onChange({ ...value, ...pair })}
        errors={errors}
        personal={[value.first_name, value.last_name, value.email]}
      />
    </div>
  );
}

/**
 * La wilaya d'abord, puis seulement ses communes. Si elle est facultative, « Je préfère ne pas
 * répondre » est un choix à part, qui grise les deux listes.
 */
export function PlaceField(props: {
  value: Commune | null;
  /** `started` : une wilaya est choisie, mais pas encore sa commune. */
  onChange: (commune: Commune | null, started: boolean) => void;
  required?: boolean;
  hint?: string;
  error?: string | null;
}) {
  const { t } = useTranslation();
  const text = useErrorText();
  const { value, onChange } = props;
  const [wilayas, setWilayas] = useState<Wilaya[]>([]);
  const [wilaya, setWilaya] = useState(value?.wilaya_code ?? 0);
  const [communes, setCommunes] = useState<Commune[]>([]);
  const [secret, setSecret] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stale = false;
    const lists = [
      wilayas.length === 0 && api.wilayas().then((found) => !stale && setWilayas(found)),
      wilaya > 0 && api.communes(wilaya).then((found) => !stale && setCommunes(found)),
    ];
    Promise.all(lists).catch((e: unknown) => !stale && setFailed(e));
    return () => void (stale = true);
  }, [wilaya, wilayas.length, attempt]);
  const shown = communes.filter((c) => c.wilaya_code === wilaya);
  const choose = (code: number) => {
    setWilaya(code);
    onChange(null, code > 0);
  };
  return (
    <div className="@container">
      <div className="grid gap-4 @lg:grid-cols-2">
        <Field label={t('auth.wilaya')} optional={!props.required}>
          {(p) => (
            <Select
              {...p}
              disabled={secret}
              value={wilaya}
              onChange={(e) => choose(Number(e.target.value))}
            >
              <option value={0}>{t(secret ? 'auth.unsaid' : 'auth.choose')}</option>
              {wilayas.map((w) => (
                <option key={w.code} value={w.code}>
                  {`${String(w.code).padStart(2, '0')} ${placeName(w)}`}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('auth.commune')} hint={props.hint} error={props.error}>
          {(p) => (
            <Select
              {...p}
              disabled={!wilaya || secret}
              value={value?.id ?? ''}
              onChange={(e) => {
                const found = shown.find((c) => c.id === Number(e.target.value)) ?? null;
                onChange(found, !found);
              }}
            >
              <option value="">
                {t(secret ? 'auth.unsaid' : wilaya ? 'auth.choose' : 'auth.wilayaFirst')}
              </option>
              {shown.map((c) => (
                <option key={c.id} value={c.id}>
                  {placeName(c)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      {failed !== null && !secret && (
        <div className="mt-3 space-y-2">
          <Message tone="error">{`${t('auth.placesFailed')} ${text(failed)}`}</Message>
          <Button
            look="secondary"
            onClick={() => {
              setFailed(null);
              setAttempt(attempt + 1);
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      )}
      {!props.required && (
        <div className="mt-2">
          <Check
            label={t('auth.communeNone')}
            checked={secret}
            onChange={(on) => {
              setSecret(on);
              choose(0);
            }}
          />
        </div>
      )}
    </div>
  );
}

/** Toutes les spécialités, rangées par famille, avec une recherche. */
export function SpecialtyPicker(props: {
  options: Specialty[];
  value: string | null;
  onChange: (code: string | null) => void;
  /** Nombre de médecins par spécialité, écrit à côté du nom. */
  counts?: Map<string, number>;
}) {
  const { t } = useTranslation();
  const { options, value, onChange, counts } = props;
  const [query, setQuery] = useState('');
  const words = plain(query).split(/\s+/).filter(Boolean);
  const found = options.filter((s) => {
    const about = plain(`${s.name_fr} ${s.name_ar} ${specialtyName(s)}`);
    return words.every((w) => about.includes(w));
  });
  return (
    <div>
      <div className="relative mb-3">
        <MagnifyingGlassIcon
          size={20}
          className="pointer-events-none absolute start-3 top-3 text-ink-2"
          aria-hidden
        />
        <Input
          type="search"
          dir="auto"
          className="ps-10"
          aria-label={t('search.findSpecialty')}
          placeholder={t('search.findSpecialty')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {found.length === 0 && <p className="py-4 text-ink-2">{t('search.noSpecialty')}</p>}
      <div className="space-y-4">
        {Object.keys(FAMILIES).map((family) => {
          const own = found.filter((s) => s.family === family);
          return (
            own.length > 0 && (
              <section key={family} data-tone={family}>
                <h3 className="mb-2 flex items-center gap-2 text-tone-ink">
                  <span className="grid size-8 place-items-center rounded-full bg-tone text-on-tone">
                    <FamilyIcon family={family} size={18} />
                  </span>
                  {t(`family.${family}`)}
                </h3>
                <div className="flex flex-wrap gap-2">
                  {own.map((s) => {
                    const on = s.code === value;
                    const count = counts?.get(s.code) ?? 0;
                    return (
                      <button
                        key={s.code}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onChange(on ? null : s.code)}
                        className={cx(
                          'min-h-11 rounded-control border-2 px-3 text-start',
                          on
                            ? 'border-tone bg-tone font-medium text-on-tone'
                            : 'border-transparent bg-tone-soft hover:border-tone',
                          counts && !count && !on && 'opacity-75',
                        )}
                      >
                        {specialtyName(s)}
                        {counts && count > 0 && (
                          <span className="tabular ms-2 font-medium">{count}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            )
          );
        })}
      </div>
    </div>
  );
}
