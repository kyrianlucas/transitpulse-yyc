import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { StopArrivalsResponse, StopSummary } from '@transitpulse/shared';
import { App } from '../App.js';
import type { Fetcher } from '../hooks/useApi.js';

const STOP: StopSummary = {
  stopId: '9632',
  stopCode: '9632',
  name: "EB 80 AV NE @ Martha's WY",
  lat: 51,
  lon: -114,
};

function arrivalsResponse(): StopArrivalsResponse {
  const now = Math.floor(Date.now() / 1000);
  return {
    stop: STOP,
    now,
    predictionsFeedTimestamp: now - 40,
    arrivals: [
      {
        tripId: 'A',
        routeShortName: '23',
        headsign: 'Saddletowne',
        scheduledAt: now + 120,
        expectedAt: now + 300,
        delaySeconds: 180,
        status: 'live',
        noBusTracked: false,
      },
      {
        tripId: 'B',
        routeShortName: '34',
        headsign: 'Falconridge',
        scheduledAt: now + 900,
        expectedAt: now + 900,
        delaySeconds: null,
        status: 'scheduled',
        noBusTracked: true,
      },
      {
        tripId: 'C',
        routeShortName: '23',
        headsign: 'Saddletowne',
        scheduledAt: now + 1500,
        expectedAt: now + 1500,
        delaySeconds: null,
        status: 'canceled',
        noBusTracked: false,
      },
    ],
    reliability: {
      hour: 21,
      dayType: 'weekend',
      days: 28,
      routes: [
        {
          route: '23',
          stats: {
            arrivals: 150,
            onTimePct: 71.6,
            earlyPct: 5,
            latePct: 23.4,
            avgDelaySeconds: 120,
            tripsChecked: 40,
            ghostTrips: 1,
            ghostPct: 2.5,
            canceledTrips: 1,
          },
        },
      ],
    },
  };
}

/** A pretend API that remembers what was asked. */
function fakeApi() {
  const urls: string[] = [];
  const fetcher: Fetcher = vi.fn(async (url: string) => {
    urls.push(url);
    if (url.startsWith('/api/stops?q=')) return Response.json(url.includes('martha') ? [STOP] : []);
    if (url === '/api/stops/9632/arrivals') return Response.json(arrivalsResponse());
    return Response.json({ error: 'Stop not found' }, { status: 404 });
  });
  return { fetcher, urls };
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.location.hash = '';
});

describe('My stop page', () => {
  it('finds a stop by name and opens it', async () => {
    window.location.hash = '#/stop';
    render(<App fetcher={fakeApi().fetcher} />);

    await userEvent.type(screen.getByLabelText(/Stop name/), 'martha');
    await userEvent.click(await screen.findByRole('link', { name: /Martha's WY/ }));

    expect(await screen.findByRole('heading', { name: /Martha's WY/ })).toBeTruthy();
  });

  it('lists the next buses with live status, warnings and reliability', async () => {
    window.location.hash = '#/stop/9632';
    render(<App fetcher={fakeApi().fetcher} />);

    const list = await screen.findByRole('list', { name: 'Next buses' });
    const [live, ghost, cancelled] = within(list).getAllByRole('listitem');

    expect(live?.textContent).toMatch(/Saddletowne/);
    expect(live?.textContent).toMatch(/Live · 3 min late/);
    expect(live?.textContent).toMatch(/5 min/);
    expect(live?.textContent).toMatch(/On time 72% of the time around 9 p\.m\. on weekends/);

    expect(ghost?.textContent).toMatch(/No bus is tracked on this trip right now/);
    expect(ghost?.textContent).toMatch(/Not enough history/); // route 34 has none

    expect(cancelled?.textContent).toMatch(/Cancelled/);
  });

  it('remembers my stop on this device', async () => {
    window.location.hash = '#/stop/9632';
    render(<App fetcher={fakeApi().fetcher} />);

    await userEvent.click(await screen.findByRole('button', { name: /Save as my stop/ }));
    expect(screen.getByRole('button', { name: /My stop/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(JSON.parse(localStorage.getItem('transitpulse.myStop')!)).toEqual({
      stopId: '9632',
      name: STOP.name,
    });

    cleanup();
    window.location.hash = '#/stop';
    render(<App fetcher={fakeApi().fetcher} />);
    expect(screen.getByRole('link', { name: STOP.name })).toBeTruthy();
  });

  it('asks for fresh arrivals every 30 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = '#/stop/9632';
    const api = fakeApi();
    render(<App fetcher={api.fetcher} />);
    await screen.findByRole('list', { name: 'Next buses' });
    const asked = () => api.urls.filter((u) => u.endsWith('/arrivals')).length;
    expect(asked()).toBe(1);

    await act(() => vi.advanceTimersByTimeAsync(30_000));

    expect(asked()).toBe(2);
  });

  it('says so when the stop does not exist', async () => {
    window.location.hash = '#/stop/0000';
    render(<App fetcher={fakeApi().fetcher} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Stop not found/);
  });
});
