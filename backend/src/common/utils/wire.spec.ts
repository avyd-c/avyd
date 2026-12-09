import { withWireId, withWireIds } from './wire';

describe('wire ids', () => {
  it('adds _id from id and keeps every field', () => {
    const row = { id: '3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b', name: 'سارا' };

    expect(withWireId(row)).toEqual({ ...row, _id: row.id });
    // The input is not mutated: the same Prisma row may be reused.
    expect(row).not.toHaveProperty('_id');
  });

  it('maps a list and treats a missing list as empty', () => {
    expect(withWireIds([{ id: 'a' }, { id: 'b' }])).toEqual([
      { id: 'a', _id: 'a' },
      { id: 'b', _id: 'b' },
    ]);
    expect(withWireIds(undefined)).toEqual([]);
    expect(withWireIds(null)).toEqual([]);
  });
});
