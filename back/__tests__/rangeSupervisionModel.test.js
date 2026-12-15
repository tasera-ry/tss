/* eslint-env jest */
// Mock the knex connection so the model can be exercised without a database.
jest.mock('../knex/knex', () => require('../tests/fakeKnex').createFakeKnex());

const knex = require('../knex/knex');
const model = require('../models/rangeSupervision');

// Fields allowed through the model's constraints.
const supervision = {
  scheduled_range_supervision_id: 5,
  range_supervisor: 'present',
  notice: 'Shooting starts at noon',
};

describe('models/rangeSupervision', () => {
  beforeEach(() => {
    knex.clear();
  });

  describe('create', () => {
    it('saves the allowed fields with their values and drops extra fields', async () => {
      await model.create({ ...supervision, role: 'supervisor', track_id: 1, unknown: 'x' });

      expect(knex.queries().find((q) => q.op === 'insert').data).toEqual(supervision);
    });

    it('does not crash on missing fields', async () => {
      await model.create({ scheduled_range_supervision_id: 5, range_supervisor: 'present' });

      expect(knex.queries().find((q) => q.op === 'insert').data).toEqual({
        scheduled_range_supervision_id: 5,
        range_supervisor: 'present',
      });
    });

    it.each([
      ['null', null],
      ['an array', [1, 2]],
      ['a date', new Date(0)],
      ['an object', { nested: true }],
    ])('keeps non-plain values (%s) as-is', async (_name, value) => {
      await model.create({
        scheduled_range_supervision_id: 5,
        range_supervisor: 'present',
        notice: value,
      });

      expect(knex.queries().find((q) => q.op === 'insert').data.notice).toBe(value);
    });

    it('reports an existing supervision by its key, even when other fields differ', async () => {
      await model.create({ ...supervision });

      // The key column (scheduled_range_supervision_id) decides, so
      // extra unknown fields must not reach the read (real Postgres:
      // "column does not exist") and a different status or notice must
      // not turn the insert into a duplicate-key error.
      await expect(
        model.create({ ...supervision, range_supervisor: 'absent', notice: 'Moved to the evening', unknown: 'x' })
      ).rejects.toThrow('already exists');
    });
  });
});
