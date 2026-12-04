import { describe, expect, it } from 'vitest';
import { formatDelay } from './delay.js';

describe('formatDelay', () => {
  it('calls small delays "On time"', () => {
    expect(formatDelay(0)).toBe('On time');
    expect(formatDelay(29)).toBe('On time');
    expect(formatDelay(-29)).toBe('On time');
  });

  it('rounds late delays to whole minutes', () => {
    expect(formatDelay(30)).toBe('1 min late');
    expect(formatDelay(185)).toBe('3 min late');
  });

  it('describes negative delays as early', () => {
    expect(formatDelay(-90)).toBe('2 min early');
  });
});
