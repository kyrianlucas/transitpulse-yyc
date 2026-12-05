import { memo } from 'react';
import { divIcon, type DivIcon } from 'leaflet';
import { Marker, Popup } from 'react-leaflet';
import type { GhostTrip } from '@transitpulse/shared';
import { formatClock, formatMissing } from '../lib/ghosts.js';

/*
 * A ghost is drawn where the bus *should* be by the timetable, as a hollow,
 * dashed badge, so it is clearly "not a real bus" next to the solid ones.
 */
const iconCache = new Map<string, DivIcon>();

function ghostIcon(route: string): DivIcon {
  let icon = iconCache.get(route);
  if (!icon) {
    icon = divIcon({
      className: 'ghost-icon',
      html: `<span>${route.replace(/[^A-Za-z0-9]/g, '')}</span>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
      popupAnchor: [0, -14],
    });
    iconCache.set(route, icon);
  }
  return icon;
}

interface Props {
  ghost: GhostTrip;
  now: number;
}

export const GhostMarker = memo(function GhostMarker({ ghost, now }: Props) {
  if (ghost.expectedLat === null || ghost.expectedLon === null) return null;
  return (
    <Marker
      position={[ghost.expectedLat, ghost.expectedLon]}
      icon={ghostIcon(ghost.routeShortName)}
      zIndexOffset={-100} // real buses stay on top
    >
      <Popup>
        <strong>Ghost bus: route {ghost.routeShortName}</strong>
        {ghost.headsign && <> to {ghost.headsign}</>}
        <br />
        Scheduled {formatClock(ghost.startTime)} – {formatClock(ghost.endTime)}
        <br />
        No bus on this trip ({formatMissing(ghost.missingSince, now)}).
        <br />
        <small>Shown where the timetable says it should be.</small>
      </Popup>
    </Marker>
  );
});
