import L from 'leaflet';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { Doctor } from '../api/client';
import { isCalm } from '../lib/prefs';
import { baseMap, type Point } from '../ui/PointMap';

export type Practice = Doctor['practice'];
interface Spot {
  practice: Practice;
  open: boolean;
  family?: string;
}

/** Un repère par cabinet, à la couleur de sa spécialité s'il reçoit, gris sinon. */
export default function DoctorMap(props: {
  practices: Spot[];
  selected: number | null;
  here: Point | null;
  onSelect: (id: number) => void;
}) {
  const { t } = useTranslation();
  const { practices, selected, here, onSelect } = props;
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const select = useRef(onSelect);
  useEffect(() => void (select.current = onSelect), [onSelect]);

  useEffect(() => {
    const m = baseMap(box.current!, isCalm());
    map.current = m;
    layer.current = L.layerGroup().addTo(m);
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(box.current!);
    return () => {
      resize.disconnect();
      m.remove();
    };
  }, []);

  // Le contenu, pas l'objet : la liste est relue toutes les 15 secondes.
  const content = JSON.stringify(practices);
  useEffect(() => {
    layer.current!.clearLayers();
    for (const { practice, open, family } of JSON.parse(content) as Spot[]) {
      const look = `pin ${open ? 'pin-open' : ''} ${practice.id === selected ? 'pin-on' : ''}`;
      L.marker([practice.latitude, practice.longitude], {
        icon: L.divIcon({
          className: '',
          html: `<span class="${look}" data-tone="${family ?? 'brand'}"></span>`,
          iconSize: [44, 44],
        }),
        title: practice.name,
        alt: practice.name,
        zIndexOffset: practice.id === selected ? 1000 : 0,
      })
        .on('click', () => select.current(practice.id))
        .addTo(layer.current!);
    }
    if (here) {
      const at: L.LatLngTuple = [here.latitude, here.longitude];
      // Deux cercles : environ 2 et 5 km autour de vous.
      for (const radius of [5000, 2000])
        L.circle(at, {
          radius,
          color: '#72c792',
          weight: 2,
          fillColor: '#72c792',
          fillOpacity: 0.12,
          interactive: false,
        }).addTo(layer.current!);
      L.circleMarker(at, {
        radius: 9,
        color: '#ffffff',
        weight: 4,
        fillColor: '#72c792',
        fillOpacity: 1,
        interactive: false,
      }).addTo(layer.current!);
    }
  }, [content, selected, here]);

  useEffect(() => {
    const all = (JSON.parse(content) as Spot[]).map((x) => x.practice);
    const one = all.find((p) => p.id === selected);
    if (here && !one) {
      map.current!.setView([here.latitude, here.longitude], 12, { animate: false });
    } else if (all.length) {
      const shown = one ? [one] : all;
      map.current!.fitBounds(L.latLngBounds(shown.map((p) => [p.latitude, p.longitude])), {
        padding: [40, 40],
        maxZoom: 15,
        animate: false,
      });
    }
  }, [content, selected, here]);

  return (
    <div
      ref={box}
      dir="ltr"
      role="region"
      aria-label={t('patient.map')}
      className="isolate h-72 w-full overflow-hidden rounded-sheet @4xl:h-[calc(100dvh-9rem)]"
    />
  );
}
