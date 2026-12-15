/* eslint-env jest */
// Tests for the knex fake itself. The fake is only useful if it behaves
// like knex where it matters: passing here must mean passing against a
// real database, so the fake must not accept what knex or Postgres
// would reject.
const { createFakeKnex } = require('../tests/fakeKnex');

describe('tests/fakeKnex', () => {
  let knex;

  beforeEach(() => {
    knex = createFakeKnex();
  });

  describe('insert', () => {
    it('fills in only real serial columns, not required foreign keys', async () => {
      // members.user_id is a required foreign key in the migrations, so
      // the fake must not invent a value Postgres would reject the row for.
      await knex('members').insert({ members: 42 });

      expect(knex.rows('members')).toEqual([{ members: 42 }]);
    });

    it('assigns ids above every stored id, including ones inserted explicitly', async () => {
      await knex('user').insert({ id: 5, name: 'Explicit' });
      await knex('user').insert({ name: 'Auto' });

      expect(knex.rows('user').map((row) => row.id)).toEqual([5, 6]);
    });

    it('accepts an array of rows and gives each its own id', async () => {
      await knex('user').insert([{ name: 'Mark' }, { name: 'Sara' }]);

      expect(knex.rows('user').map((row) => [row.id, row.name])).toEqual([
        [1, 'Mark'],
        [2, 'Sara'],
      ]);
    });

    it('upserts with onConflict().merge(), updating the stored row', async () => {
      await knex('members').insert({ user_id: 7, members: 42, associations: 3, raffle: true });
      await knex('members')
        .insert({ user_id: 7, members: 50, associations: 4 })
        .onConflict('user_id')
        .merge();

      expect(knex.rows('members')).toEqual([
        { user_id: 7, members: 50, associations: 4, raffle: true },
      ]);
    });

    it('merge(["col"]) updates only the listed columns, like knex', async () => {
      await knex('members').insert({ user_id: 7, members: 42, associations: 3 });
      await knex('members')
        .insert({ user_id: 7, members: 50, associations: 4 })
        .onConflict('user_id')
        .merge(['members']);

      expect(knex.rows('members')).toEqual([
        { user_id: 7, members: 50, associations: 3 },
      ]);
    });

    it('keeps the stored row with onConflict().ignore() and returns no row for it', async () => {
      await knex('members').insert({ user_id: 7, members: 42, associations: 3, raffle: true });
      const ids = await knex('members')
        .returning('user_id')
        .insert({ user_id: 7, members: 50, associations: 4 })
        .into('members')
        .onConflict('user_id')
        .ignore();

      expect(knex.rows('members')).toEqual([
        { user_id: 7, members: 42, associations: 3, raffle: true },
      ]);
      expect(ids).toEqual([]);
    });

    it('rejects onConflict() without a terminating action, like knex', async () => {
      await knex('members').insert({ user_id: 7 });

      await expect(
        knex('members').insert({ user_id: 7 }).onConflict('user_id')
      ).rejects.toThrow('fakeKnex: onConflict() without a terminating ignore()/merge()');
    });
  });

  describe('where', () => {
    it('rejects an undefined binding, like knex', async () => {
      await expect(knex('user').where('id', undefined)).rejects.toThrow(
        'Undefined binding(s) detected'
      );
      await expect(knex('user').where({ id: undefined })).rejects.toThrow(
        'Undefined binding(s) detected'
      );
    });
  });

  describe('select / first / pluck', () => {
    beforeEach(async () => {
      await knex('user').insert([
        { id: 1, name: 'Mark', email: 'mark@example.com', role: 'superuser' },
        { id: 2, name: 'Sara', email: 'sara@example.com', role: 'user' },
      ]);
    });

    it('selects a single column given as a string, like user.getEmail', async () => {
      const rows = await knex.from('user').select('email').where({ id: 1 }).first();

      expect(rows).toEqual({ email: 'mark@example.com' });
    });

    it('first() resolves to the first matching row', async () => {
      const row = await knex('user').where({ role: 'user' }).first('name');

      expect(row).toEqual({ name: 'Sara' });
    });

    it('first() resolves to undefined when nothing matches', async () => {
      const row = await knex('user').where({ id: 99 }).first();

      expect(row).toBeUndefined();
    });

    it('pluck() resolves to the column values, like user.getSuperusers', async () => {
      const ids = await knex.from('user').pluck('id').where({ role: 'user' });

      expect(ids).toEqual([2]);
    });
  });
});
