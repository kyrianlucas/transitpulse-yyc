import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { HealthResponse } from '@transitpulse/shared';
import { App } from './App.js';

function mockFetch(impl: () => Promise<unknown>) {
  vi.stubGlobal('fetch', vi.fn(impl));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('lists each service from /api/health', async () => {
    const health: HealthResponse = {
      status: 'degraded',
      services: { postgres: 'up', redis: 'down' },
      checkedAt: '2026-12-03T12:00:00Z',
    };
    mockFetch(() => Promise.resolve({ json: () => Promise.resolve(health) }));

    render(<App />);

    expect(await screen.findByText('postgres: up')).toBeTruthy();
    expect(screen.getByText('redis: down')).toBeTruthy();
  });

  it('says so when the API cannot be reached', async () => {
    mockFetch(() => Promise.reject(new Error('network down')));

    render(<App />);

    expect(await screen.findByText('Cannot reach the API server.')).toBeTruthy();
  });

  it('always shows the City of Calgary licence attribution', () => {
    mockFetch(() => new Promise(() => {}));
    render(<App />);
    expect(screen.getByText(/Open Government Licence – City of Calgary/)).toBeTruthy();
  });
});
