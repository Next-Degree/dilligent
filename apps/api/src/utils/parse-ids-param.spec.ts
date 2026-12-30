import { parseIdsParam } from './parse-ids-param';

describe('parseIdsParam', () => {
  it.each([
    ['comma-separated', 'frm_1, frm_2,', ['frm_1', 'frm_2']],
    ['repeated', ['frm_1', 'frm_2,frm_3'], ['frm_1', 'frm_2', 'frm_3']],
    ['duplicated', 'frm_1,frm_1', ['frm_1']],
    ['blank', ' , ', undefined],
    ['missing', undefined, undefined],
  ])('parses a %s param', (_label, raw, expected) => {
    expect(parseIdsParam(raw)).toEqual(expected);
  });
});
