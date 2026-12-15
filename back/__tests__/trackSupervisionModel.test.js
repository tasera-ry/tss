/* eslint-env jest */
// Mock the knex connection so the model can be exercised without a database.
jest.mock('../knex/knex', () => require('../tests/fakeKnex').createFakeKnex());

const knex = require('../knex/knex');
const model = require('../models/trackSupervision');

// Fields allowed through the model's constraints. track_supervisor uses
// 'closed' because 'present' is gated by the range-officer-presence rule
// (#464), which is not what these field-filtering tests are about.
const supervision = {
  scheduled_range_supervision_id: 5,
  track_id: 2,
  track_supervisor: 'closed',
  visitors: 8,
  notice: 'Shooting starts at noon',
};

describe('models/trackSupervision', () => {
  beforeEach(() => {
    knex.clear();
  });

  describe('create', () => {
    it('saves the allowed fields with their values and drops extra fields', async () => {
      await model.create({ ...supervision, role: 'supervisor', range_supervisor: 'present', unknown: 'x' });

      expect(knex.queries().find((q) => q.op === 'insert').data).toEqual(supervision);
    });

    it('does not crash on missing fields', async () => {
      await model.create({
        scheduled_range_supervision_id: 5,
        track_id: 2,
        track_supervisor: 'closed',
      });

      expect(knex.queries().find((q) => q.op === 'insert').data).toEqual({
        scheduled_range_supervision_id: 5,
        track_id: 2,
        track_supervisor: 'closed',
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
        track_id: 2,
        track_supervisor: 'closed',
        notice: value,
      });

      expect(knex.queries().find((q) => q.op === 'insert').data.notice).toBe(value);
    });

    it('reports an existing supervision by its key, even when other fields differ', async () => {
      await model.create({ ...supervision });

      // The composite key (scheduled_range_supervision_id, track_id)
      // decides, so extra unknown fields must not reach the read (real
      // Postgres: "column does not exist") and a different notice must
      // not turn the insert into a duplicate-key error.
      await expect(
        model.create({ ...supervision, notice: 'Moved to the evening', role: 'supervisor', unknown: 'x' })
      ).rejects.toThrow('already exists');
    });
  });
});
