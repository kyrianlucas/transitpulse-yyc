import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReliabilityOverview, ReliabilityStats, RouteReliability } from '@transitpulse/shared';
import { App } from '../App.js';
import type { Fetcher } from '../hooks/useApi.js';

const stats = (overrides: Partial<ReliabilityStats>): ReliabilityStats => ({
  arrivals: 500,
  onTimePct: 80,
  earlyPct: 5,
  latePct: 15,
  avgDelaySeconds: 90,
  tripsChecked: 100,
  ghostTrips: 2,
  ghostPct: 2,
  canceledTrips: 0,
  ...overrides,
});

const OVERVIEW: ReliabilityOverview = {
  days: 28,
  from: 0,
  to: 0,
  routes: [
    { route: '3', ...stats({ onTimePct: 81 }) },
    { route: '72', ...stats({ onTimePct: 64 }) },
    { route: '201', ...stats({ arrivals: 4, onTimePct: 10 }) }, // too little data
  ],
};

const ROUTE_72: RouteReliability = {
  route: '72',
  days: 28,
  from: 0,
  to: 0,
  overall: stats({ onTimePct: 64, ghostTrips: 3, tripsChecked: 150, ghostPct: 2 }),
  cells: [
    { dayOfWeek: 3, hour: 8, ...stats({ arrivals: 40, onTimePct: 55, avgDelaySeconds: 240 }) },
  ],
};

/** A pretend API: answers like our server would, and remembers what was asked. */
function fakeApi(failWith?: string) {
  const urls: string[] = [];
  const fetcher: Fetcher = vi.fn(async (url: string) => {
    urls.push(url);
    if (failWith) return Response.json({ error: failWith }, { status: 500 });
    const body = url.startsWith('/api/reliability/72') ? ROUTE_72 : OVERVIEW;
    return Response.json(body);
  });
  return { fetcher, urls };
}

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const routeOrder = () =>
  screen
    .getAllByRole('row')
    .slice(1) // header row
    .map((row) => within(row).getAllByRole('rowheader')[0]?.textContent);

describe('Reliability page', () => {
  it('lists routes least on time first, with too-little-data routes last', async () => {
    window.location.hash = '#/reliability';
    const api = fakeApi();
    render(<App fetcher={api.fetcher} />);

    await screen.findByRole('table');
    expect(routeOrder()).toEqual(['72', '3', '201']);
    expect(screen.getByText('not enough data')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'By route number' }));
    expect(routeOrder()).toEqual(['3', '72', '201']);
  });

  it('opens a route with its numbers and a day x hour heatmap', async () => {
    window.location.hash = '#/reliability';
    const api = fakeApi();
    render(<App fetcher={api.fetcher} />);

    await userEvent.click(await screen.findByRole('link', { name: '72' }));

    expect(await screen.findByRole('heading', { name: 'Route 72 reliability' })).toBeTruthy();
    expect(screen.getByText('3 of 150 (2%)')).toBeTruthy(); // ghost trips card
    const cell = screen.getByLabelText(/Wednesday 8 a\.m\. · 55% on time \(40 arrivals\)/);
    expect(cell.textContent).toBe('55');
    expect(cell.getAttribute('aria-label')).toMatch(/average 4 min late/);
  });

  it('asks the server again when the period changes', async () => {
    window.location.hash = '#/reliability';
    const api = fakeApi();
    render(<App fetcher={api.fetcher} />);
    await screen.findByRole('table');

    await userEvent.selectOptions(screen.getByLabelText('Period'), '7');

    await waitFor(() => expect(api.urls.at(-1)).toBe('/api/reliability?days=7'));
  });

  it('shows the error when the server fails', async () => {
    window.location.hash = '#/reliability';
    render(<App fetcher={fakeApi('database is down').fetcher} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/database is down/);
  });
});
