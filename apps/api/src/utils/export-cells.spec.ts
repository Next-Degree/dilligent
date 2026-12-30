import { humanizeEnum, memberDisplayName, toIsoDate } from './export-cells';

describe('export cell formatters', () => {
  it('humanizeEnum turns snake_case into a sentence-case label', () => {
    expect(humanizeEnum('very_unlikely')).toBe('Very unlikely');
    expect(humanizeEnum('open')).toBe('Open');
    expect(humanizeEnum(null)).toBe('');
  });

  it('toIsoDate returns the UTC calendar date', () => {
    expect(toIsoDate(new Date('2026-12-21T23:59:00Z'))).toBe('2026-12-21');
  });

  it('memberDisplayName prefers the name, then the email, then empty', () => {
    expect(
      memberDisplayName({ user: { name: ' Ada ', email: 'ada@example.com' } }),
    ).toBe('Ada');
    expect(
      memberDisplayName({ user: { name: null, email: 'ada@example.com' } }),
    ).toBe('ada@example.com');
    expect(memberDisplayName(null)).toBe('');
  });
});
