import { memo } from 'react';
import { divIcon, type DivIcon } from 'leaflet';
import { Marker, Popup } from 'react-leaflet';
import { ROUTE_TYPE, type LiveVehicle } from '@transitpulse/shared';

/*
 * Each vehicle is a small round badge showing its route number.
 * We use a "divIcon" (plain HTML + CSS) instead of image icons: it's light,
 * easy to style, and lets CSS animate the badge gliding to its new position.
 */

// Making an icon is cheap but not free; with ~300 buses every 30 s it adds up.
// Icons only differ by route number and type, so we reuse them.
const iconCache = new Map<string, DivIcon>();

function iconFor(vehicle: LiveVehicle): DivIcon {
  const label = vehicle.routeShortName ?? '?';
  const kind =
    vehicle.routeType === ROUTE_TYPE.CTRAIN
      ? 'train'
      : vehicle.routeType === ROUTE_TYPE.BUS
        ? 'bus'
        : 'unknown';
  const key = `${kind}:${label}`;
  let icon = iconCache.get(key);
  if (!icon) {
    icon = divIcon({
      className: `vehicle-icon vehicle-icon--${kind}`,
      html: `<span>${label.replace(/[^A-Za-z0-9]/g, '')}</span>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
      popupAnchor: [0, -14],
    });
    iconCache.set(key, icon);
  }
  return icon;
}

interface Props {
  vehicle: LiveVehicle;
  ageLabel: string;
}

/**
 * memo(): React skips re-drawing a marker whose props didn't change.
 * When a new snapshot arrives, only buses that actually moved are updated.
 */
export const VehicleMarker = memo(function VehicleMarker({ vehicle, ageLabel }: Props) {
  return (
    <Marker position={[vehicle.lat, vehicle.lon]} icon={iconFor(vehicle)}>
      <Popup>
        <strong>
          {vehicle.routeType === ROUTE_TYPE.CTRAIN ? 'CTrain' : 'Route'}{' '}
          {vehicle.routeShortName ?? 'unknown'}
        </strong>
        {vehicle.headsign && <> to {vehicle.headsign}</>}
        <br />
        Vehicle {vehicle.vehicleId}
        <br />
        <small>Position reported {ageLabel}</small>
      </Popup>
    </Marker>
  );
});
