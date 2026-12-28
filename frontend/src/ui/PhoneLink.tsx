// Un numéro, son propriétaire, et une couleur par propriétaire : on ne les confond plus.
import { BuildingsIcon, HeadsetIcon, StethoscopeIcon, type Icon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { cx } from '.';
import type { Tone } from './tones';

export type Owner = 'cabinet' | 'doctor' | 'secretary';
const OWNERS: Record<Owner, [Icon, Tone | 'FEMME_ENFANT']> = {
  cabinet: [BuildingsIcon, 'leaf'],
  doctor: [StethoscopeIcon, 'sky'],
  secretary: [HeadsetIcon, 'FEMME_ENFANT'],
};

/** « 0550123456 » se lit mieux « 0550 12 34 56 ». */
export const spaced = (phone: string) =>
  phone.replace(/^(\+213)?(\d{2,4})(\d\d)(\d\d)(\d\d)$/, (_, country: string, ...parts: string[]) =>
    [country, ...parts.slice(0, 4)].filter(Boolean).join(' '),
  );

export function PhoneLink(props: {
  owner: Owner;
  phone: string | null | undefined;
  /** De qui est ce numéro, pour un lecteur d'écran. */
  name?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const { owner, phone, name } = props;
  if (!phone) return null;
  const [Shape, tone] = OWNERS[owner];
  return (
    <a
      href={`tel:${phone}`}
      data-tone={tone}
      className={cx(
        'group inline-flex min-h-13 items-center gap-2.5 rounded-button bg-tone-soft py-1.5 ps-1.5 pe-4 text-tone-ink transition-[scale,box-shadow] hover:shadow-[0_0_0_2px_var(--tone)] active:scale-[0.98]',
        props.className,
      )}
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-[11px] bg-tone text-on-tone transition-[rotate] group-hover:-rotate-8">
        <Shape size={22} weight="fill" aria-hidden />
      </span>
      <span className="leading-tight">
        <span className="sr-only">{`${t('patient.call')} ${name ?? ''} `}</span>
        <span className="block text-sm">{t(`phone.${owner}`)}</span>
        <span className="ltr tabular block font-medium whitespace-nowrap">{spaced(phone)}</span>
      </span>
    </a>
  );
}
