import { createElement } from 'react';
import {
  AmbulanceIcon,
  BabyIcon,
  BoneIcon,
  BrainIcon,
  DropIcon,
  EarIcon,
  EyeIcon,
  HandIcon,
  HeartbeatIcon,
  MicroscopeIcon,
  PersonSimpleRunIcon,
  ScanIcon,
  ScissorsIcon,
  StethoscopeIcon,
  SyringeIcon,
  ToothIcon,
  WindIcon,
  type Icon,
  type IconProps,
} from '@phosphor-icons/react';
import type { PatientTicket, StaffTicket } from '../api/client';

export type Tone = 'brand' | 'leaf' | 'sky' | 'alert' | 'mute' | 'mint' | 'sun';

/** Couleur d'un ticket selon son état. Le mot est toujours écrit à côté. */
export function stateTone(x: Pick<PatientTicket | StaffTicket, 'state' | 'absence_reason'>): Tone {
  switch (x.state) {
    case 'EN_ATTENTE':
      return 'brand';
    case 'APPELE':
      return 'mint';
    case 'EN_CONSULTATION':
    case 'TERMINE':
      return 'leaf';
    case 'ABSENT':
      return x.absence_reason === 'NON_PRESENTE' ? 'alert' : 'mute';
  }
}
export const stateKey = (x: Pick<PatientTicket | StaffTicket, 'state' | 'absence_reason'>) =>
  x.absence_reason ? `absence.${x.absence_reason}` : `state.${x.state}`;

/** Une famille de spécialités = une couleur et un dessin. Ordre d'affichage dans la recherche. */
export const FAMILIES: Record<string, Icon> = {
  GENERALE: StethoscopeIcon,
  FEMME_ENFANT: BabyIcon,
  COEUR: HeartbeatIcon,
  TETE: BrainIcon,
  VENTRE: DropIcon,
  OS_PEAU: BoneIcon,
  DENTS: ToothIcon,
  CHIRURGIE: ScissorsIcon,
  EXAMENS: MicroscopeIcon,
};
/** Un dessin plus précis que celui de la famille, quand il existe. */
const OWN: Record<string, Icon> = {
  OPHTALMOLOGIE: EyeIcon,
  ORL: EarIcon,
  DERMATOLOGIE: HandIcon,
  PNEUMOLOGIE: WindIcon,
  RADIOLOGIE: ScanIcon,
  MEDECINE_SPORT: PersonSimpleRunIcon,
  REEDUCATION: PersonSimpleRunIcon,
  MEDECINE_URGENCE: AmbulanceIcon,
  ENDOCRINOLOGIE: SyringeIcon,
};
type Look = { family?: string | null; code?: string } & IconProps;
export const FamilyIcon = ({ family, code, ...props }: Look) =>
  createElement(OWN[code ?? ''] ?? FAMILIES[family ?? ''] ?? StethoscopeIcon, {
    'aria-hidden': true,
    ...props,
  });
