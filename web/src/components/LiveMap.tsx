import { useEffect } from 'react';
import { MapContainer, TileLayer, useMap } from 'react-leaflet';
import { latLngBounds } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  DATA_ATTRIBUTION,
  DATA_LICENCE_URL,
  type GhostTrip,
  type LiveVehicle,
} from '@transitpulse/shared';
import { formatAge } from '../lib/vehicles.js';
import { GhostMarker } from './GhostMarker.js';
import { VehicleMarker } from './VehicleMarker.js';

const CALGARY_CENTER: [number, number] = [51.045, -114.07];

const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors | ' +
  `<a href="${DATA_LICENCE_URL}" target="_blank" rel="noreferrer">${DATA_ATTRIBUTION}</a>`;

/** When the user picks a route, zoom the map to that route's vehicles (once per pick). */
function FitToRoute({ route, vehicles }: { route: string | null; vehicles: LiveVehicle[] }) {
  const map = useMap();
  const hasVehicles = vehicles.length > 0;
  useEffect(() => {
    if (!route || !hasVehicles) return;
    const bounds = latLngBounds(vehicles.map((v) => [v.lat, v.lon] as [number, number]));
    map.fitBounds(bounds.pad(0.3), { maxZoom: 14 });
    // Only re-fit when the chosen route changes, not on every 30 s update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, hasVehicles, map]);
  return null;
}

/** Below this zoom level, buses are small dots; at or above it, badges with route numbers. */
export const LABEL_ZOOM = 14;
/** Up to this many vehicles on the map, always show route numbers. */
const MAX_ALWAYS_LABELLED = 60;

/**
 * At rush hour there are 600+ buses. Zoomed out to the whole city, 600 numbered
 * badges become an unreadable pile, so we add a CSS class that shrinks them to
 * dots until the user zooms in. Changing one class is far cheaper than
 * re-creating 600 markers.
 */
function ZoomClass({ vehicleCount }: { vehicleCount: number }) {
  const map = useMap();
  // A few vehicles (one route) never pile up, so they always get their numbers.
  const fewVehicles = vehicleCount <= MAX_ALWAYS_LABELLED;
  useEffect(() => {
    const update = () =>
      map
        .getContainer()
        .classList.toggle('map--zoomed-out', !fewVehicles && map.getZoom() < LABEL_ZOOM);
    update();
    map.on('zoomend', update);
    return () => {
      map.off('zoomend', update);
    };
  }, [map, fewVehicles]);
  return null;
}

interface Props {
  vehicles: LiveVehicle[];
  ghosts: GhostTrip[];
  route: string | null;
  now: number;
}

export function LiveMap({ vehicles, ghosts, route, now }: Props) {
  return (
    <MapContainer center={CALGARY_CENTER} zoom={11} className="map">
      <TileLayer
        attribution={ATTRIBUTION}
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <ZoomClass vehicleCount={vehicles.length} />
      <FitToRoute route={route} vehicles={vehicles} />
      {vehicles.map((v) => (
        <VehicleMarker key={v.vehicleId} vehicle={v} ageLabel={formatAge(now - v.timestamp)} />
      ))}
      {ghosts.map((g) => (
        <GhostMarker key={g.tripId} ghost={g} now={now} />
      ))}
    </MapContainer>
  );
}
