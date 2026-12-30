import {
  CSV_UTF8_BOM,
  buildCsv,
  csvExportFilename,
  neutralizeCsvFormula,
  toCsvField,
  toSafeCsvCell,
  toCsvRow,
} from './csv';

describe('csv utils', () => {
  describe('neutralizeCsvFormula', () => {
    it.each([
      '=SUM(A1)',
      '+1',
      '-1',
      '@cmd',
      '\tx',
      '\rx',
      '\nx',
      '＝1',
      '＋1',
      '－1',
      '＠x',
    ])('prefixes formula-leading value %j with an apostrophe', (value) => {
      expect(neutralizeCsvFormula(value)).toBe(`'${value}`);
    });

    it('leaves ordinary text alone', () => {
      expect(neutralizeCsvFormula('Data breach')).toBe('Data breach');
      expect(neutralizeCsvFormula('a=b')).toBe('a=b');
    });
  });

  describe('toCsvField', () => {
    it('quotes and doubles embedded quotes', () => {
      expect(toCsvField('say "hi"')).toBe('"say ""hi"""');
    });

    it('keeps commas and newlines inside the quoted cell', () => {
      expect(toCsvField('a,b\nc')).toBe('"a,b\nc"');
    });

    it('renders null and undefined as empty cells', () => {
      expect(toCsvField(null)).toBe('""');
      expect(toCsvField(undefined)).toBe('""');
    });

    it('stringifies numbers and booleans', () => {
      expect(toCsvField(3)).toBe('"3"');
      expect(toCsvField(false)).toBe('"false"');
    });

    it('neutralises formulas before quoting', () => {
      expect(toCsvField('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    });
  });

  it('toCsvRow joins fields with commas', () => {
    expect(toCsvRow(['a', null, 'c'])).toBe('"a","","c"');
  });

  it('buildCsv prefixes a BOM and joins rows with CRLF', () => {
    const csv = buildCsv({
      headers: ['A', 'B'],
      rows: [
        ['1', '2'],
        ['3', null],
      ],
    });
    expect(csv.startsWith(CSV_UTF8_BOM)).toBe(true);
    expect(csv.slice(1).split('\r\n')).toEqual([
      '"A","B"',
      '"1","2"',
      '"3",""',
    ]);
  });

  it('buildCsv emits only the header when there are no rows', () => {
    expect(buildCsv({ headers: ['A'], rows: [] })).toBe(`${CSV_UTF8_BOM}"A"`);
  });

  it('csvExportFilename uses the UTC date', () => {
    expect(
      csvExportFilename({
        prefix: 'risks',
        date: new Date('2026-12-21T23:00:00Z'),
      }),
    ).toBe('risks-2026-12-21.csv');
  });

  it('keeps toSafeCsvCell identical to toCsvField for strings', () => {
    for (const value of ['plain', 'say "hi"', '=SUM(A1)', '']) {
      expect(toSafeCsvCell(value)).toBe(toCsvField(value));
    }
    expect(toSafeCsvCell('=SUM(A1)')).toBe(`"'=SUM(A1)"`);
  });
});
