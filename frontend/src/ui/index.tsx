// Composants partagés. Aucun écran ne redéfinit un bouton, un champ ou un message.
import {
  ArrowLeftIcon,
  CircleNotchIcon,
  WarningCircleIcon,
  XIcon,
  type Icon,
} from '@phosphor-icons/react';
import {
  useLayoutEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { LANGS, setLang, type Lang } from '../i18n';

const cx = (...parts: (string | false | undefined | null)[]) => parts.filter(Boolean).join(' ');

// --- Boutons

const LOOK = {
  primary: 'glossy bg-brand text-on-brand',
  secondary: 'glass text-brand-ink',
  quiet: 'text-brand-ink hover:bg-tint',
  // Sur un fond de couleur : le bouton blanc reste blanc, de jour comme de nuit.
  light: 'glossy bg-white text-[#10262a]',
  // Posé sur une photo ou sur la nuit : on devine ce qu'il y a derrière.
  glass: 'glass-night text-on-night',
  danger: 'glossy bg-tone text-on-tone',
  dangerQuiet: 'text-tone-ink hover:bg-tone-soft',
};
/** Un lien qui a l'air d'un bouton principal. */
export const LINK_BUTTON =
  'glossy inline-flex min-h-14 items-center justify-center gap-2 rounded-button bg-brand px-6 text-lg font-medium text-on-brand';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof LOOK;
  size?: 'compact' | 'normal' | 'large';
  icon?: Icon;
  busy?: boolean;
}

export function Button({
  look = 'primary',
  size = 'normal',
  icon: IconShape,
  busy = false,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      data-tone={look.startsWith('danger') ? 'alert' : undefined}
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-button font-medium transition-[background-color,scale,box-shadow] active:scale-[0.97] disabled:cursor-not-allowed',
        !busy && 'disabled:opacity-60',
        size === 'compact' && 'min-h-11 px-3 text-base whitespace-nowrap',
        size === 'normal' && 'min-h-11 px-4 text-base',
        size === 'large' && 'min-h-14 px-6 text-lg',
        LOOK[look],
        className,
      )}
    >
      {busy ? (
        <CircleNotchIcon size={20} className="animate-spin" aria-hidden />
      ) : (
        IconShape && <IconShape size={20} aria-hidden />
      )}
      {children}
    </button>
  );
}

// --- Formulaires

const CONTROL =
  'block w-full min-h-11 rounded-control border-2 bg-sheet px-3 text-lg text-ink placeholder:text-ink-2';

interface FieldProps {
  label: string;
  hint?: string;
  error?: string | null;
  optional?: boolean;
  children: (props: {
    id: string;
    'aria-describedby'?: string;
    'aria-invalid'?: true;
  }) => ReactNode;
}

export function Field({ label, hint, error, optional, children }: FieldProps) {
  const id = useId();
  const { t } = useTranslation();
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
        {optional && <span className="font-normal text-ink-2"> ({t('common.optional')})</span>}
      </label>
      {children({
        id,
        'aria-describedby': note ? `${id}-note` : undefined,
        'aria-invalid': error ? true : undefined,
      })}
      {note && (
        <p
          id={`${id}-note`}
          className={cx('mt-1 text-sm', error ? 'text-tone-ink' : 'text-ink-2')}
          data-tone={error ? 'alert' : undefined}
        >
          {note}
        </p>
      )}
    </div>
  );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  const bad = rest['aria-invalid'];
  return (
    <input
      {...rest}
      className={cx(CONTROL, bad ? 'border-[var(--alert)]' : 'border-ink-2/50', className)}
    />
  );
}

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cx(CONTROL, 'border-ink-2/50 py-2', className)} />;
}

export function Select({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...rest}
      className={cx(
        CONTROL,
        'border-ink-2/50 disabled:cursor-not-allowed disabled:border-dashed disabled:bg-line disabled:text-ink-2',
        className,
      )}
    />
  );
}

interface ChoiceProps<T extends string> {
  legend: string;
  hideLegend?: boolean;
  value: T | null;
  onChange: (value: T) => void;
  options: { value: T; label: string; help?: string; end?: ReactNode }[];
  inline?: boolean;
}

/** Choix unique : de vrais boutons radio, utilisables au clavier. */
export function Choice<T extends string>(props: ChoiceProps<T>) {
  const { legend, hideLegend, value, onChange, options, inline } = props;
  const name = useId();
  return (
    <fieldset>
      <legend className={hideLegend ? 'sr-only' : 'mb-1 font-medium'}>{legend}</legend>
      <div
        className={cx('flex gap-2', !inline ? 'flex-col' : options.length > 2 && 'max-sm:flex-col')}
      >
        {options.map((o) => (
          <label
            key={o.value}
            className={cx(
              'flex min-h-11 flex-1 items-center gap-3 rounded-control border-2 px-3 py-2',
              'has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-mint',
              value === o.value
                ? 'border-brand bg-tint'
                : 'border-line bg-sheet hover:border-brand',
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="size-5 shrink-0 accent-brand focus-visible:shadow-none focus-visible:outline-none"
            />
            <span className="flex-1">
              <span className={cx('block', o.help ? 'text-lg font-medium' : undefined)}>
                {o.label}
              </span>
              {o.help && <span className="block text-ink-2">{o.help}</span>}
            </span>
            {o.end}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Check(props: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
        className="size-5 accent-brand"
      />
      {props.label}
    </label>
  );
}

// --- Messages et états

export function Message({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'you' | 'error';
  children: ReactNode;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      data-tone={{ info: 'brand', you: 'mint', error: 'alert' }[tone]}
      className={cx(
        'flex items-start gap-2 rounded-control px-3 py-2',
        'bg-tone-soft',
        tone === 'error' && 'text-tone-ink',
      )}
    >
      {tone === 'error' && <WarningCircleIcon size={20} className="mt-0.5 shrink-0" aria-hidden />}
      <div className="flex-1">{children}</div>
    </div>
  );
}

export function Empty(props: { title: string; help?: string; children?: ReactNode }) {
  return (
    <div className="py-12 text-start">
      <h2 className="text-xl">{props.title}</h2>
      {props.help && <p className="mt-1 max-w-prose text-ink-2">{props.help}</p>}
      {props.children && <div className="mt-4">{props.children}</div>}
    </div>
  );
}

export function Loading({ lines = 4 }: { lines?: number }) {
  const { t } = useTranslation();
  return (
    <div role="status" className="space-y-3 py-4">
      <span className="sr-only">{t('common.loading')}</span>
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="h-14 animate-pulse rounded-control bg-tint" />
      ))}
    </div>
  );
}

/** Première lecture impossible : on explique et on propose de réessayer. */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <Empty title={t('network.unreachable')} help={message}>
      <Button look="secondary" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </Empty>
  );
}

// --- Fenêtre

interface DialogProps {
  title: string;
  onClose: () => void;
  /** Presque tout l'écran, pour un formulaire de page entière. */
  huge?: boolean;
  children: ReactNode;
}

/** `<dialog>` natif : Échap, piège du focus et retour du focus sont gérés par le navigateur. */
export function Dialog({ title, onClose, huge, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const { t } = useTranslation();
  // Avant le retrait de la page, pour que le focus revienne au bouton d'origine.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        'mx-auto mt-auto mb-0 w-full rounded-t-sheet p-0 text-ink shadow-float sm:my-auto sm:rounded-sheet',
        huge ? 'max-w-7xl bg-ground' : 'max-w-lg bg-sheet',
      )}
    >
      <div className="max-h-[88dvh] overflow-y-auto p-6">
        <div className="mb-4 flex items-start gap-4">
          <h2 id={id} className="flex-1 text-xl">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="-m-2 grid size-11 place-items-center rounded-control hover:bg-tint"
          >
            <XIcon size={20} aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

// --- Marque

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 text-lg whitespace-nowrap font-medium">
      {/* Deux verts le jour ; tout blanc la nuit et sur une photo. */}
      <svg
        viewBox="142 85 1082 1082"
        className={cx('size-9 shrink-0', light ? 'text-white' : 'text-logo')}
        fill="currentColor"
        aria-hidden
      >
        <path
          fillRule="evenodd"
          d="M548.5 448C515.1 476.6 487.6 512.4 490.8 558.3C513.3 567.6 527 579.7 527.3 605.6C527.5 622 523 633.2 510.3 643.8C460.5 685.3 382.1 608.6 462.7 556.9C467.2 522.6 470.9 511.1 485.8 480.1C444.2 485.1 382.7 525.9 350.6 554.8C301.4 599.1 268.3 657.8 256.3 723C214.3 951.9 465.2 1081.4 658.7 1092.9C757.1 1098.7 819.2 1086.5 911.9 1056.9C860.9 1099 763.1 1132.4 698.6 1148C635.2 1163.4 562.6 1170.7 497.9 1161.9C284.4 1133 111.1 959.4 170.3 733.3C191.3 652.8 236.8 584.1 301.8 532.4C360.6 485.7 473 435.2 548.5 448ZM822.7 694.6C826.4 676 832.9 655.1 833 634.8C833.5 563.6 786.2 493 716.3 474.7C721.1 487.3 726.8 502.4 731.5 516C775.8 529.7 787 561.7 795.3 603.4C798.3 618.4 803.7 633.9 799 649.2C794.4 664.6 786.9 668.5 774.8 676.3C769.3 679.9 767.3 684.6 759.6 685.4C751.7 686.2 743.1 682.5 740 674.8C734.8 662 745.9 649.3 759.9 651.3C763.2 651.8 769.1 656.7 770.6 656.2C792 648.4 774.3 601.6 768.9 588.5C738.4 514.2 701.5 523.8 675.1 594C671.3 604.3 663.3 625.6 664.1 637C664.6 644.2 667.1 655.9 674.8 658.8C676.4 659.4 683.5 654.4 687.3 654.2C699.7 653.7 710.2 663.9 706.3 676.4C699.5 697.9 678 685.8 666.9 677.2C633.5 651.3 644.7 630 653.2 594.9C661.6 559.9 668 539 701.8 520.4C701 489.4 682.6 470.7 660.7 449.6C794.7 428.8 979.3 562.1 1004 694.4C983.7 695.3 962.9 695.3 942.8 694.3C928.8 635.8 862.4 635.7 847.8 693.7C836.9 694.9 834 695 822.7 694.6ZM451 606a27 27 0 1 0 54 0a27 27 0 1 0-54 0Z"
        />
        <circle cx="613.5" cy="255" r="169" />
        <rect x="867" y="665" width="56" height="107" rx="28" />
        <rect x="1034.5" y="665" width="56" height="107" rx="28" />
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="52"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M900 954L959 1010L1080 895"
        />
        <path
          className={light ? undefined : 'fill-logo-2'}
          d="M806 711H856V744A39.5 39.5 0 0 0 935 744V711H1022V744A40 40 0 0 0 1102 744V711H1134A74 74 0 0 1 1208 785V1043A76 76 0 0 1 1132 1119H864Q900 1102 934 1077H1130A36 36 0 0 0 1166 1041V824H778V1030Q778 1048 785 1064Q764 1070 743 1073Q736 1056 736 1030V781A70 70 0 0 1 806 711Z"
        />
      </svg>
      <span className="ltr">DZ-MedQueue</span>
    </span>
  );
}

const SHORT: Record<Lang, string> = { fr: 'FR', en: 'EN', ar: 'ع' };

/** Avant la connexion seulement : ensuite, la langue se règle dans les réglages. */
export function LangPicker({ light }: { light?: boolean }) {
  const { t, i18n } = useTranslation();
  const at = LANGS.findIndex((l) => l.value === i18n.language);
  return (
    <div
      role="group"
      aria-label={t('profile.language')}
      className={cx(
        'relative inline-grid grid-cols-3 rounded-full p-1',
        light ? 'glass-night' : 'glass',
      )}
    >
      {/* La pastille glisse d'une langue à l'autre. */}
      <span
        className="slide absolute inset-y-1 w-11 rounded-full bg-mint"
        style={{ insetInlineStart: `calc(0.25rem + ${at} * 2.75rem)` }}
        aria-hidden
      />
      {LANGS.map((l) => (
        <button
          key={l.value}
          type="button"
          lang={l.value}
          title={l.label}
          aria-label={`${SHORT[l.value]} ${l.label}`}
          aria-pressed={l.value === i18n.language}
          onClick={() => setLang(l.value)}
          className={cx(
            'relative grid size-11 place-items-center rounded-full font-medium transition-colors',
            l.value === i18n.language
              ? 'text-on-mint'
              : light
                ? 'text-on-night hover:bg-white/15'
                : 'text-ink hover:bg-tint',
          )}
        >
          {SHORT[l.value]}
        </button>
      ))}
    </div>
  );
}

// --- Petits éléments partagés

/** Retour dans l'application. Sans page précédente (lien ouvert directement), `to` sert. */
export function BackButton({ to, light }: { to: string; light?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const first = useLocation().key === 'default';
  return (
    <button
      type="button"
      onClick={() => void (first ? navigate(to, { replace: true }) : navigate(-1))}
      className={cx(
        '-ms-2 inline-flex min-h-11 items-center gap-1.5 rounded-control px-2 font-medium',
        light ? 'text-on-night hover:bg-night-2' : 'text-brand-ink hover:bg-tint',
      )}
    >
      <ArrowLeftIcon size={20} className="rtl:-scale-x-100" aria-hidden />
      {t('common.back')}
    </button>
  );
}

/** Interrupteur : un réglage qui s'applique tout de suite, sans « Enregistrer ». */
export function Switch(props: {
  label: string;
  help?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-14 items-center gap-4 py-2">
      <span className="flex-1">
        <label id={id} htmlFor={`${id}-switch`} className="block cursor-pointer font-medium">
          {props.label}
        </label>
        {props.help && <span className="block text-sm text-ink-2">{props.help}</span>}
      </span>
      <button
        type="button"
        id={`${id}-switch`}
        role="switch"
        aria-checked={props.checked}
        aria-labelledby={id}
        onClick={() => props.onChange(!props.checked)}
        className="grid h-11 w-14 shrink-0 place-items-center"
      >
        <span
          className={cx(
            'flex h-8 w-14 items-center rounded-full border-2 px-0.5 transition-colors',
            props.checked ? 'justify-end border-brand bg-brand' : 'border-ink-2 bg-sheet',
          )}
        >
          <span className={cx('size-6 rounded-full', props.checked ? 'bg-on-brand' : 'bg-ink-2')} />
        </span>
      </button>
    </div>
  );
}

export { cx };
