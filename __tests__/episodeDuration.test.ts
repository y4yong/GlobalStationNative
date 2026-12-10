import { isValidEpisodeDuration } from '../src/data/episodeDuration';

describe('episode duration', () => {
  it('accepts any positive whole-number duration', () => {
    expect(isValidEpisodeDuration(1)).toBe(true);
    expect(isValidEpisodeDuration(30)).toBe(true);
    expect(isValidEpisodeDuration(60)).toBe(true);
    expect(isValidEpisodeDuration(2400)).toBe(true);
  });

  it('rejects zero, negative, and non-integer values', () => {
    expect(isValidEpisodeDuration(0)).toBe(false);
    expect(isValidEpisodeDuration(-1)).toBe(false);
    expect(isValidEpisodeDuration(30.5)).toBe(false);
    expect(isValidEpisodeDuration(Number.NaN)).toBe(false);
  });
});
