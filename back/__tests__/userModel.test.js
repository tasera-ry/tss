/* eslint-env jest */
// Mock the knex connection so the model can be exercised without a database.
jest.mock('../knex/knex', () => require('../tests/fakeKnex').createFakeKnex());

const knex = require('../knex/knex');
const model = require('../models/user');

// Fields allowed through the model's user constraint list.
const user = {
  name: 'Mark',
  digest: 'password_digest',
  role: 'superuser',
  email: 'mark@email.com',
};

// A user the update tests operate on, seeded into the fake database.
const seededUser = {
  id: 7,
  name: 'Club',
  digest: 'd',
  role: 'association',
  email: 'club@email.com',
};

const seedUser = () => knex('user').insert(seededUser);

// Statements issued against the members table (the supervisor raffle rows).
const membersQueries = () => knex.queries().filter((q) => q.table === 'members');

describe('models/user', () => {
  beforeEach(() => {
    knex.clear();
  });

  describe('create', () => {
    it('saves the allowed user fields with their values and drops extra fields', async () => {
      await model.create({
        ...user,
        phone: '+358 40 1234567',
        associationId: 3,
        reset_token: 'token',
        reset_token_expire: new Date(0),
        unknown: 'x',
      });

      expect(knex.queries().find((q) => q.op === 'insert' && q.table === 'user').data).toEqual(user);
    });

    it('does not crash on missing fields', async () => {
      await model.create({ name: 'Mark' });

      expect(knex.queries().find((q) => q.op === 'insert').data).toEqual({ name: 'Mark' });
    });

    it.each([
      ['null', null],
      ['an array', [1, 2]],
      ['a date', new Date(0)],
      ['an object', { nested: true }],
    ])('keeps non-plain values (%s) as-is', async (_name, value) => {
      await model.create({ name: value, digest: 'password_digest', role: 'superuser' });

      expect(knex.queries().find((q) => q.op === 'insert').data.name).toBe(value);
    });

    // The association constraint list ({ phone }) is used when role is 'association'.
    it('with role association, also inserts the phone from the association field list', async () => {
      await model.create({ ...user, role: 'association', phone: '+358 40 1234567', associationId: 3 });

      const inserts = knex.queries().filter((q) => q.op === 'insert');
      // Creating an association also inserts its members row (#521).
      expect(inserts.map((q) => q.table)).toEqual(['user', 'association', 'members']);
      expect(inserts[0].data).toEqual({ ...user, role: 'association' });
      expect(inserts[1].data).toEqual({ user_id: 1, phone: '+358 40 1234567' });
    });

    // The officer constraint list ({ associationId }) is used when role is 'rangeofficer'.
    it('with role rangeofficer, also inserts the associationId from the officer field list', async () => {
      await model.create({ ...user, role: 'rangeofficer', phone: '+358 40 1234567', associationId: 3 });

      const inserts = knex.queries().filter((q) => q.op === 'insert');
      expect(inserts.map((q) => q.table)).toEqual(['user', 'association_rangeofficers']);
      expect(inserts[1].data).toEqual({ rangeofficer_id: 1, association_id: 3 });
    });

    it('with role association, inserts a members row so the club shows up on the raffle page', async () => {
      await model.create({ ...user, role: 'association' });

      const insert = membersQueries().find((q) => q.op === 'insert');
      expect(insert.data).toEqual({
        user_id: 1,
        members: 0,
        associations: 0,
        raffle: false,
      });
    });

    it('with other roles, does not insert a members row', async () => {
      await model.create(user);

      expect(membersQueries()).toEqual([]);
    });
  });

  describe('update', () => {
    beforeEach(() => seedUser());

    it('changing the role to association inserts a members row with raffle off', async () => {
      await model.update({ id: 7 }, { name: 'Club', role: 'association' });

      const insert = membersQueries().find((q) => q.op === 'insert');
      expect(insert.data).toEqual({
        user_id: 7,
        members: 0,
        associations: 0,
        raffle: false,
      });
      // user_id is the primary key, so an existing members row is kept as-is
      expect(insert.onConflict).toBe('user_id');
      expect(insert.onConflictAction).toBe('ignore');
    });

    it('changing away from association turns the raffle off instead of deleting the members row', async () => {
      await knex('members').insert({ user_id: 7, members: 5, associations: 2, raffle: true });

      await model.update({ id: 7 }, { role: 'superuser' });

      const update = membersQueries().find((q) => q.op === 'update');
      expect(update.where).toEqual({ user_id: 7 });
      expect(update.data).toEqual({ raffle: false });
      expect(membersQueries().find((q) => q.op === 'delete')).toBeUndefined();
      // The counts survive so they are not lost if the role is changed back
      expect(knex.rows('members')).toEqual([
        { user_id: 7, members: 5, associations: 2, raffle: false },
      ]);
    });

    it('changing an association to rangeofficer also turns the raffle off', async () => {
      await knex('members').insert({ user_id: 7, members: 5, associations: 2, raffle: true });

      await model.update({ id: 7 }, { role: 'rangeofficer', associationId: 3 });

      // The rangeofficer association is stored...
      const officerInsert = knex.queries()
        .find((q) => q.op === 'insert' && q.table === 'association_rangeofficers');
      expect(officerInsert.data).toEqual({ rangeofficer_id: 7, association_id: 3 });
      // ...and the members row is kept out of the raffle
      expect(knex.rows('members')).toEqual([
        { user_id: 7, members: 5, associations: 2, raffle: false },
      ]);
    });

    it('keeps the counts when the role is changed away and back', async () => {
      await knex('members').insert({ user_id: 7, members: 5, associations: 2, raffle: true });

      await model.update({ id: 7 }, { role: 'superuser' });
      await model.update({ id: 7 }, { role: 'association' });

      expect(knex.rows('members')).toEqual([
        { user_id: 7, members: 5, associations: 2, raffle: false },
      ]);
    });

    it('updates without a role leave the members row alone', async () => {
      await model.update({ id: 7 }, { name: 'Just renamed' });

      expect(membersQueries()).toEqual([]);
    });
  });
});
