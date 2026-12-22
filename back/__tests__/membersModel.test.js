/* eslint-env jest */
// Mock the knex connection so the model can be exercised without a database.
jest.mock('../knex/knex', () => require('../tests/fakeKnex').createFakeKnex());

const knex = require('../knex/knex');
const model = require('../models/members');

// Fields allowed through the model's create constraints.
const members = { user_id: 7, members: 42, associations: 3 };

describe('models/members', () => {
  beforeEach(() => {
    knex.clear();
  });

  describe('create', () => {
    it('saves the allowed fields with their values and drops extra fields', async () => {
      // raffle is not in the create constraint list, even though update allows it
      await model.create({ ...members, raffle: true, role: 'admin', digest: 'secret', unknown: 'x' });

      expect(knex.queries().find((q) => q.op === 'insert').data).toEqual(members);
    });

    it('does not crash on missing fields', async () => {
      await model.create({ user_id: 7 });

      expect(knex.queries().find((q) => q.op === 'insert').data).toEqual({ user_id: 7 });
    });

    it('upserts when the row already exists, updating the counts but not raffle', async () => {
      // Associations get their members row on creation already (#521), so
      // a plain insert would hit the user_id primary key. The upsert must
      // update the counts and leave the raffle flag alone.
      await knex('members').insert({ user_id: 7, members: 10, associations: 2, raffle: true });

      const ids = await model.create({ ...members });

      const upsert = knex.queries().find((q) => q.op === 'insert' && q.table === 'members' && q.onConflict);
      expect(upsert.onConflict).toBe('user_id');
      expect(upsert.onConflictAction).toBe('merge');
      expect(knex.rows('members')).toEqual([
        { user_id: 7, members: 42, associations: 3, raffle: true },
      ]);
      expect(ids).toEqual([{ user_id: 7 }]);
    });

    it.each([
      ['null', null],
      ['an array', [1, 2]],
      ['a date', new Date(0)],
      ['an object', { nested: true }],
    ])('keeps non-plain values (%s) as-is', async (_name, value) => {
      await model.create({ user_id: 7, members: value });

      expect(knex.queries().find((q) => q.op === 'insert').data.members).toBe(value);
    });
  });

  describe('update', () => {
    it('writes the allowed fields with their values and drops extra fields', async () => {
      await model.create({ ...members });

      // raffle is in the update constraint list
      await model.update(
        { user_id: 7 },
        { members: 50, raffle: false, role: 'admin', digest: 'secret', unknown: 'x' }
      );

      expect(knex.queries().find((q) => q.op === 'update').data).toEqual({
        members: 50,
        raffle: false,
      });
    });

    it('rejects when the row does not exist, like the API 404', async () => {
      await expect(
        model.update({ user_id: 99 }, { members: 50 })
      ).rejects.toThrow('Didn\'t identify id(s) to update');
    });

    it('rejects when the update contains no allowed fields, like knex', async () => {
      await model.create({ ...members });

      await expect(model.update({ user_id: 7 }, { role: 'admin' })).rejects.toThrow(
        'Empty .update() call detected!'
      );
    });
  });
});
