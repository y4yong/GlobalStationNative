import { isShortEpisodeDuration } from '../src/data/episodeDuration';

describe('short episode duration', () => {
  it('accepts inclusive 30–60 second durations', () => {
    expect(isShortEpisodeDuration(30)).toBe(true);
    expect(isShortEpisodeDuration(60)).toBe(true);
  });

  it('rejects durations outside the range and non-integer values', () => {
    expect(isShortEpisodeDuration(29)).toBe(false);
    expect(isShortEpisodeDuration(61)).toBe(false);
    expect(isShortEpisodeDuration(30.5)).toBe(false);
    expect(isShortEpisodeDuration(Number.NaN)).toBe(false);
  });
});
