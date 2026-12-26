import { formatDateTime, formatFromNow } from './date.utils';

describe('date utils', () => {
  const spaces = (text: string) => text.replace(/\s/g, ' ');

  it('should format a date in the language of the user', () => {
    const date = new Date(Date.UTC(2026, 11, 26, 18, 9));
    expect(spaces(formatDateTime(date))).toMatch(/^Dec 26, 2026,? (at )?6:09 PM$/);
    expect(spaces(formatDateTime(date.getTime(), 'fr'))).toMatch(/^26 déc. 2026(,| à)? 18:09$/);
  });

  it.each([
    [20, 'in 20 seconds', 'dans 20 secondes'],
    [90, 'in 2 minutes', 'dans 2 minutes'],
    [3 * 3600 + 60, 'in 3 hours', 'dans 3 heures'],
    [-2 * 86400, '2 days ago', 'il y a 2 jours'],
    [65 * 86400, 'in 2 months', 'dans 2 mois'],
    [800 * 86400, 'in 2 years', 'dans 2 ans'],
  ])('should tell %d seconds from now', (seconds, en, fr) => {
    jest.spyOn(Date, 'now').mockReturnValue(0);
    expect(spaces(formatFromNow(seconds * 1000))).toBe(en);
    expect(spaces(formatFromNow(seconds * 1000, 'fr'))).toBe(fr);
    jest.restoreAllMocks();
  });
});
