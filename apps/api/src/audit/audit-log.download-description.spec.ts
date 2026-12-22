jest.mock('@db', () => ({
  AuditLogEntityType: {},
  CommentEntityType: {},
}));

import { extractDownloadDescription } from './audit-log.utils';

describe('extractDownloadDescription', () => {
  it('describes the risk register CSV export', () => {
    expect(extractDownloadDescription('/v1/risks/export.csv', 'GET')).toBe(
      'Exported risk register CSV',
    );
  });

  it('describes the vendor list CSV export', () => {
    expect(
      extractDownloadDescription('/v1/vendors/export.csv?x=1', 'GET'),
    ).toBe('Exported vendor list CSV');
  });

  it('accepts a trailing slash like the other download paths', () => {
    expect(extractDownloadDescription('/v1/risks/export.csv/', 'GET')).toBe(
      'Exported risk register CSV',
    );
  });

  it('ignores non-GET requests and unrelated paths', () => {
    expect(
      extractDownloadDescription('/v1/risks/export.csv', 'POST'),
    ).toBeNull();
    expect(extractDownloadDescription('/v1/risks/rsk_123', 'GET')).toBeNull();
  });
});
