import { ROUTE_TYPE, type LiveVehicle } from '@transitpulse/shared';

/** Show every route, or only one route number. */
export function filterVehicles(vehicles: LiveVehicle[], route: string | null): LiveVehicle[] {
  return route ? vehicles.filter((v) => v.routeShortName === route) : vehicles;
}

export function countByType(vehicles: LiveVehicle[]) {
  return {
    buses: vehicles.filter((v) => v.routeType === ROUTE_TYPE.BUS).length,
    trains: vehicles.filter((v) => v.routeType === ROUTE_TYPE.CTRAIN).length,
    unknown: vehicles.filter((v) => v.routeType === null).length,
  };
}

/** 7 -> "7s ago", 95 -> "1 min ago", 4000 -> "1 h ago". */
export function formatAge(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

/** Route numbers present in the live data, sorted 1, 2, 3 ... 201 (for the filter list). */
export function liveRouteNumbers(vehicles: readonly { routeShortName: string | null }[]): string[] {
  const routes = new Set(vehicles.flatMap((v) => (v.routeShortName ? [v.routeShortName] : [])));
  return [...routes].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}
