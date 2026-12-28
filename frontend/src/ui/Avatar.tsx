import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { cx } from '.';

// Une photo n'est demandée qu'une fois par version : la date change quand elle change.
const cache = new Map<string, Promise<string>>();
const load = (id: number, version: string) => {
  const key = `${id}|${version}`;
  if (!cache.has(key)) {
    const url = api.photo(id).then((blob) => URL.createObjectURL(blob));
    url.catch(() => cache.delete(key));
    cache.set(key, url);
  }
  return cache.get(key)!;
};

const SIZE = {
  small: 'size-9 text-sm',
  normal: 'size-12 text-lg',
  large: 'size-20 text-2xl',
  huge: 'size-28 text-3xl',
};
// Sans photo, chacun garde la même couleur partout.
const TONES = ['GENERALE', 'COEUR', 'FEMME_ENFANT', 'VENTRE', 'TETE', 'CHIRURGIE', 'DENTS'];

/** Photo de profil, ou initiales. Décorative : le nom est toujours écrit à côté. */
export function Avatar(props: {
  id: number;
  name: string;
  photoAt: string | null;
  size?: keyof typeof SIZE;
  tone?: string;
}) {
  const { id, name, photoAt, size = 'normal', tone } = props;
  const [photo, setPhoto] = useState<{ of: string; url: string } | null>(null);
  useEffect(() => {
    if (!photoAt) return;
    let stale = false;
    load(id, photoAt).then(
      (url) => !stale && setPhoto({ of: photoAt, url }),
      () => {},
    );
    return () => void (stale = true);
  }, [id, photoAt]);

  const initials = name
    .replace(/^Dr /, '')
    .split(' ')
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
  const look = cx('shrink-0 rounded-full', SIZE[size]);
  if (photoAt && photo?.of === photoAt)
    return <img src={photo.url} alt="" className={cx(look, 'object-cover')} />;
  return (
    <span
      data-tone={tone ?? TONES[id % TONES.length]}
      className={cx(look, 'grid place-items-center bg-tone font-medium text-on-tone')}
      aria-hidden
    >
      {initials}
    </span>
  );
}
