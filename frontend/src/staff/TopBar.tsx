// Le haut de l'espace cabinet, le même pour la secrétaire et le médecin.
// L'onglet ouvert a la couleur de la page : il la prolonge, comme l'intercalaire d'un dossier.
import { GearSixIcon, type Icon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink } from 'react-router';
import type { User } from '../api/client';
import { specialtyName } from '../i18n';
import { cx, Logo } from '../ui';
import { Avatar } from '../ui/Avatar';
import { Bell } from './notices';

export interface TopItem {
  to: string;
  icon: Icon;
  label: string;
  badge?: number;
}

function Tab({ to, icon: Shape, label, badge }: TopItem) {
  return (
    <NavLink
      to={to}
      end={to === '/'}
      className={({ isActive }) =>
        cx(
          'flex min-h-13 items-center gap-2 rounded-t-control px-2.5 sm:px-3.5 font-medium 2xl:px-4 2xl:text-lg',
          isActive ? 'bg-ground text-ink' : 'text-on-night-2 hover:bg-night-2 hover:text-on-night',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Shape
            size={24}
            weight={isActive ? 'fill' : 'regular'}
            className={cx('shrink-0', isActive && 'text-tone-ink')}
            aria-hidden
          />
          <span className={isActive ? undefined : 'max-lg:sr-only'}>{label}</span>
          {!!badge && (
            <span className="tabular grid h-5 min-w-5 place-items-center rounded-full bg-mint px-1 text-sm text-on-mint">
              {badge}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}

export function TopBar(props: { user: User; items: TopItem[]; onTicket?: (id: number) => void }) {
  const { t } = useTranslation();
  const { user, items, onTicket } = props;
  return (
    <header className="bg-night text-on-night">
      <div className="mx-auto flex max-w-[92rem] flex-wrap items-end gap-x-4 px-4 pt-2 lg:px-6">
        <span className="flex min-h-13 items-center">
          <Logo light />
        </span>
        <nav aria-label={t('common.nav')} className="flex max-md:order-last lg:ms-4">
          {items.map((item) => (
            <Tab key={item.to} {...item} />
          ))}
        </nav>
        <div className="ms-auto flex min-h-13 items-center gap-1">
          <Bell light onTicket={onTicket} />
          <Link
            to="/reglages"
            aria-label={t('settings.title')}
            title={t('settings.title')}
            className="grid size-11 place-items-center rounded-control hover:bg-night-2"
          >
            <GearSixIcon size={24} aria-hidden />
          </Link>
          <Link
            to="/profil"
            className="flex min-h-11 items-center gap-2.5 rounded-control px-1.5 hover:bg-night-2"
          >
            <Avatar
              size="small"
              id={user.id}
              name={user.full_name}
              photoAt={user.photo_at}
              tone={user.specialty?.family}
            />
            <span className="max-xl:sr-only">
              <span className="block leading-tight font-medium">{user.full_name}</span>
              <span className="block text-sm text-on-night-2">
                {user.specialty ? specialtyName(user.specialty) : t(`staff.role.${user.role}`)}
              </span>
            </span>
          </Link>
        </div>
      </div>
    </header>
  );
}
