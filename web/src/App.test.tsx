import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AlertsSnapshot, LiveVehicle, VehiclesSnapshot } from '@transitpulse/shared';
import { App } from './App.js';
import { fakeSocket } from './test/fakeSocket.js';

/*
 * Leaflet needs a real browser to measure and draw the map, which the test
 * environment (jsdom) doesn't have. So we replace the map with a stand-in that
 * just lists the vehicles it was given. Everything else runs for real.
 */
vi.mock('./components/LiveMap.js', () => ({
  LiveMap: ({ vehicles }: { vehicles: LiveVehicle[] }) => (
    <ul aria-label="map">
      {vehicles.map((v) => (
        <li key={v.vehicleId}>{v.vehicleId}</li>
      ))}
    </ul>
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
});

const snapshot = (data: LiveVehicle[]): VehiclesSnapshot => ({
  feedTimestamp: Math.floor(Date.now() / 1000) - 20,
  fetchedAt: Math.floor(Date.now() / 1000),
  data,
});

afterEach(cleanup);

const mapItems = () =>
  screen.getAllByRole('listitem').filter((li) => li.closest('[aria-label="map"]'));

describe('App', () => {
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
