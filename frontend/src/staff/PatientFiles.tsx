import { FileIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api, type TicketFile } from '../api/client';
import { useSession } from '../auth/session';
import { useAction } from '../lib/useAction';
import { Button, Dialog, Message } from '../ui';

/** Documents joints. Le médecin les ouvre ; la secrétaire voit seulement qu'il y en a. */
export function PatientFiles({ ticketId, files }: { ticketId: number; files: TicketFile[] }) {
  const { t } = useTranslation();
  const isDoctor = useSession((s) => s.user?.role === 'MEDECIN');
  const { run, busy, error } = useAction();
  const [shown, setShown] = useState<{ file: TicketFile; url: string } | null>(null);
  useEffect(() => () => void (shown && URL.revokeObjectURL(shown.url)), [shown]);

  if (!files.length) return null;
  if (!isDoctor) return <p>{t('staff.filesDoctor', { count: files.length })}</p>;
  const open = (file: TicketFile) =>
    run(`file-${file.id}`, async () => {
      const url = URL.createObjectURL(await api.staff.file(ticketId, file.id));
      setShown({ file, url });
    });
  return (
    <section>
      <h3 className="mb-1 font-medium">{t('staff.files')}</h3>
      <div className="flex flex-wrap gap-2">
        {files.map((f) => (
          <Button
            key={f.id}
            look="secondary"
            icon={FileIcon}
            className="max-w-full"
            busy={busy === `file-${f.id}`}
            onClick={() => open(f)}
          >
            <span className="truncate" dir="auto">
              {f.name}
            </span>
          </Button>
        ))}
      </div>
      {error && <Message tone="error">{error}</Message>}
      {shown && (
        <Dialog title={shown.file.name} onClose={() => setShown(null)}>
          {shown.file.media_type.startsWith('image/') ? (
            <img src={shown.url} alt={shown.file.name} className="w-full" />
          ) : (
            <a
              href={shown.url}
              target="_blank"
              rel="noreferrer"
              className="glossy flex min-h-14 items-center justify-center rounded-button bg-brand px-4 text-lg font-medium text-on-brand"
            >
              {t('staff.openFile', { name: shown.file.name })}
            </a>
          )}
        </Dialog>
      )}
    </section>
  );
}
