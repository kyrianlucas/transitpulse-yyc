import { describe, expect, it } from 'vitest';
import { parseHash } from './useHashRoute.js';

describe('parseHash', () => {
  it('maps URLs to pages', () => {
    expect(parseHash('')).toEqual({ name: 'map' });
    expect(parseHash('#/')).toEqual({ name: 'map' });
    expect(parseHash('#/reliability')).toEqual({ name: 'reliability', route: null });
    expect(parseHash('#/reliability/302')).toEqual({ name: 'reliability', route: '302' });
    expect(parseHash('#/stop')).toEqual({ name: 'stop', stopId: null });
    expect(parseHash('#/stop/9632')).toEqual({ name: 'stop', stopId: '9632' });
  });
  it('ignores a route that is not a route number', () => {
    expect(parseHash('#/reliability/<script>')).toEqual({ name: 'reliability', route: null });
  });
});
