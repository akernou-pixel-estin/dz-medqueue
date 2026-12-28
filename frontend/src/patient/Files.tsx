import { FileIcon, PaperclipIcon, type Icon } from '@phosphor-icons/react';
import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui';

export const MAX_FILES = 3;
export const MAX_SIZE = 5 * 1024 * 1024;

/** Bouton de choix de fichier : le champ natif est caché, le bouton reste au clavier. */
export function FileButton(props: {
  label: string;
  accept: string;
  icon?: Icon;
  busy?: boolean;
  onPick: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={props.accept}
        hidden
        aria-label={props.label}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ''; // le même fichier peut être choisi à nouveau
          if (file) props.onPick(file);
        }}
      />
      <Button
        look="secondary"
        icon={props.icon ?? PaperclipIcon}
        busy={props.busy}
        onClick={() => input.current?.click()}
      >
        {props.label}
      </Button>
    </>
  );
}

/** Documents joints : la liste, puis le bouton tant qu'il reste de la place. */
export function FileList(props: {
  names: string[];
  busy?: boolean;
  onAdd?: (file: File) => void;
  onRemove?: (index: number) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { names, onAdd, onRemove } = props;
  return (
    <section>
      <h2 className="font-medium">{t('patient.files')}</h2>
      {onAdd && <p className="mb-2 text-sm text-ink-2">{t('patient.filesHint')}</p>}
      {names.length > 0 && (
        <ul className="mb-2">
          {names.map((name, i) => (
            <li key={`${i}-${name}`} className="flex min-h-11 items-center gap-2">
              <FileIcon size={20} className="shrink-0 text-brand-ink" aria-hidden />
              <span className="min-w-0 flex-1 truncate" dir="auto">
                {name}
              </span>
              {onRemove && (
                <Button
                  look="dangerQuiet"
                  aria-label={`${t('common.remove')} ${name}`}
                  disabled={props.busy}
                  onClick={() => onRemove(i)}
                >
                  {t('common.remove')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {onAdd && names.length < MAX_FILES && (
        <FileButton
          label={t('patient.addFile')}
          accept="application/pdf,image/*"
          busy={props.busy}
          onPick={onAdd}
        />
      )}
      {props.children}
    </section>
  );
}
