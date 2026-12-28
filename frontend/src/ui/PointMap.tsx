import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

export interface Point {
  latitude: number;
  longitude: number;
}

/** Fond de carte commun : OpenStreetMap, gratuit et sans clé. */
export function baseMap(box: HTMLElement, calm: boolean) {
  const map = L.map(box, {
    scrollWheelZoom: false, // la page défile sans rester bloquée sur la carte
    zoomAnimation: !calm,
    fadeAnimation: !calm,
    markerZoomAnimation: !calm,
  }).setView([36.7, 4.95], 9);
  map.attributionControl.setPrefix(false);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  return map;
}

/** Poser le cabinet sur la carte : un clic, ou glisser le repère. */
export default function PointMap(props: { at: Point; onMove: (point: Point) => void }) {
  const { t } = useTranslation();
  const { at, onMove } = props;
  const box = useRef<HTMLDivElement>(null);
  const tools = useRef<{ map: L.Map; pin: L.Marker } | null>(null);
  const move = useRef(onMove);
  useEffect(() => void (move.current = onMove), [onMove]);

  useEffect(() => {
    const map = baseMap(box.current!, true);
    const pin = L.marker([36.7, 4.95], {
      draggable: true,
      title: t('auth.pin'),
      alt: t('auth.pin'),
      icon: L.divIcon({
        className: '',
        html: '<span class="pin pin-open pin-on"></span>',
        iconSize: [44, 44],
      }),
    }).addTo(map);
    const tell = (p: L.LatLng) => move.current({ latitude: p.lat, longitude: p.lng });
    pin.on('dragend', () => tell(pin.getLatLng()));
    map.on('click', (e) => tell(e.latlng));
    tools.current = { map, pin };
    const resize = new ResizeObserver(() => map.invalidateSize());
    resize.observe(box.current!);
    return () => {
      resize.disconnect();
      map.remove();
    };
  }, [t]);

  useEffect(() => {
    const { map, pin } = tools.current!;
    const spot = L.latLng(at.latitude, at.longitude);
    pin.setLatLng(spot);
    // Une autre commune : la carte s'y déplace. Un petit réglage : elle ne bouge pas.
    if (!map.getBounds().contains(spot) || map.getZoom() < 13) map.setView(spot, 14);
  }, [at.latitude, at.longitude]);

  return (
    <div
      ref={box}
      dir="ltr"
      role="region"
      aria-label={t('auth.pinHelp')}
      className="isolate h-64 w-full overflow-hidden rounded-control border-2 border-line"
    />
  );
}
