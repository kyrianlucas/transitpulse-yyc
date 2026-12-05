import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  AlertsSnapshot,
  GhostReport,
  GhostTrip,
  LiveVehicle,
  VehiclesSnapshot,
} from '@transitpulse/shared';
import { App } from '../App.js';
import { fakeSocket } from '../test/fakeSocket.js';

/*
 * Leaflet needs a real browser to measure and draw the map, which the test
 * environment (jsdom) doesn't have. So we replace the map with a stand-in that
 * just lists the vehicles it was given. Everything else runs for real.
 */
vi.mock('../components/LiveMap.js', () => ({
  LiveMap: ({ vehicles, ghosts }: { vehicles: LiveVehicle[]; ghosts: GhostTrip[] }) => (
    <>
      <ul aria-label="map">
        {vehicles.map((v) => (
          <li key={v.vehicleId}>{v.vehicleId}</li>
        ))}
      </ul>
      <ul aria-label="ghosts on map">
        {ghosts.map((g) => (
          <li key={g.tripId}>{g.tripId}</li>
        ))}
      </ul>
    </>
  ),
}));

const bus = (vehicleId: string, route: string): LiveVehicle => ({
  vehicleId,
  tripId: null,
  routeId: null,
  lat: 51,
  lon: -114,
  bearing: null,
  timestamp: 0,
  routeShortName: route,
  routeType: 3,
  headsign: null,
  blockId: null,
});

const snapshot = (data: LiveVehicle[]): VehiclesSnapshot => ({
  feedTimestamp: Math.floor(Date.now() / 1000) - 20,
  fetchedAt: Math.floor(Date.now() / 1000),
  data,
});

afterEach(cleanup);

const mapItems = () =>
  screen.getAllByRole('listitem').filter((li) => li.closest('[aria-label="map"]'));

describe('Live map page', () => {
  it('shows "Connecting" until the server answers, then "Live"', () => {
    const server = fakeSocket();
    render(<App connect={server.connect} />);
    expect(screen.getByRole('status').textContent).toMatch(/Connecting/);

    act(() => server.serverSends('connect'));

    expect(screen.getByRole('status').textContent).toMatch(/Live/);
  });

  it('puts every pushed vehicle on the map and updates when new data arrives', () => {
    const server = fakeSocket();
    render(<App connect={server.connect} />);

    act(() => server.serverSends('vehicles', snapshot([bus('a', '3'), bus('b', '4')])));
    expect(mapItems()).toHaveLength(2);
    expect(screen.getByRole('status').textContent).toMatch(/updated 2\ds ago/);

    act(() => server.serverSends('vehicles', snapshot([bus('a', '3')])));
    expect(mapItems()).toHaveLength(1);
  });

  it("filters the map by route and shows that route's alerts", async () => {
    const server = fakeSocket();
    render(<App connect={server.connect} />);
    const alerts: AlertsSnapshot = {
      feedTimestamp: 0,
      fetchedAt: 0,
      data: [
        {
          id: 'A1',
          header: 'Route 3 detour',
          description: '',
          effect: 'DETOUR',
          activePeriods: [],
          routeIds: ['3'],
          stopIds: [],
        },
        {
          id: 'A2',
          header: 'Route 4 stop closed',
          description: '',
          effect: null,
          activePeriods: [],
          routeIds: ['4'],
          stopIds: [],
        },
      ],
    };
    act(() => {
      server.serverSends('vehicles', snapshot([bus('a', '3'), bus('b', '4'), bus('c', '3')]));
      server.serverSends('alerts', alerts);
    });

    await userEvent.selectOptions(screen.getByLabelText('Route'), '3');

    expect(mapItems().map((li) => li.textContent)).toEqual(['a', 'c']);
    expect(screen.getByText('Route 3 detour')).toBeTruthy();
    expect(screen.queryByText('Route 4 stop closed')).toBeNull();
  });

  it('lists ghost buses and puts them on the map, filtered by route', async () => {
    const server = fakeSocket();
    render(<App connect={server.connect} />);
    expect(screen.getByText(/Waiting for the first ghost check/)).toBeTruthy();

    const now = Math.floor(Date.now() / 1000);
    const ghost = (tripId: string, route: string, headsign: string): GhostTrip => ({
      tripId,
      routeShortName: route,
      headsign,
      startTime: now - 900,
      endTime: now + 900,
      missingSince: now - 420,
      expectedLat: 51,
      expectedLon: -114,
    });
    const report: GhostReport = {
      checkedAt: now,
      scheduled: 300,
      tracked: 290,
      covered: 5,
      canceled: 1,
      pending: 2,
      finishedEarly: 0,
      ghosts: [ghost('G1', '3', 'Sandstone'), ghost('G2', '72', 'Circle Route')],
    };
    act(() => {
      server.serverSends('vehicles', snapshot([bus('a', '3')]));
      server.serverSends('ghosts', report);
    });

    const ghostSection = screen.getByRole('region', { name: 'Ghost buses' });
    expect(ghostSection.textContent).toMatch(/2 trips have no bus right now/);
    expect(ghostSection.textContent).toMatch(/missing 7 min/);
    expect(ghostSection.textContent).toMatch(/Of 300 buses due now: 290 tracked/);
    const ghostPins = () => screen.getByLabelText('ghosts on map').querySelectorAll('li');
    expect(ghostPins()).toHaveLength(2);

    // Route 72 only has a ghost, no live bus, but can still be picked.
    await userEvent.selectOptions(screen.getByLabelText('Route'), '72');

    expect(screen.getByRole('region', { name: 'Ghost buses' }).textContent).toMatch(
      /1 trip has no bus right now.*Circle Route/,
    );
    expect([...ghostPins()].map((li) => li.textContent)).toEqual(['G2']);
  });

  it('shows "Offline" when the connection drops', () => {
    const server = fakeSocket();
    render(<App connect={server.connect} />);
    act(() => {
      server.serverSends('connect');
      server.serverSends('disconnect');
    });
    expect(screen.getByRole('status').textContent).toMatch(/Offline/);
  });

  it('closes the connection when the page goes away', () => {
    const server = fakeSocket();
    const { unmount } = render(<App connect={server.connect} />);
    unmount();
    expect(server.disconnected).toBe(true);
  });
});
