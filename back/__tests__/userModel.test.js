/* eslint-env jest */

// The unit test suite runs without a database, so the user model is
// exercised against a minimal chainable knex mock that records every
// statement issued to each table. The mock returns fixed results:
// inserts into user resolve to id 11, model.read resolves the user
// to id 7 and selects inside the transaction resolve to no rows.
function mockKnexFactory() {
  const ops = [];

  const builderFor = (table) => {
    const builder = {};
    for (const method of [
      'returning',
      'insert',
      'into',
      'where',
      'select',
      'update',
      'del',
      'leftJoin',
      'onConflict',
      'ignore',
      'orderBy',
    ]) {
      builder[method] = (...args) => {
        ops.push({ table, method, args });
        return builder;
      };
    }
    builder.then = (onFulfilled, onRejected) => {
      let result = [];
      const last = ops[ops.length - 1];
      const into = [...ops].reverse().find((op) => op.method === 'into');
      if (into && into.args[0] === 'user') {
        result = [{ id: 11 }];
      } else if (last && last.method === 'update') {
        result = 1;
      } else if (last && last.method === 'select' && last.args.length > 0) {
        result = [{ id: 7 }];
      }
      return Promise.resolve(result).then(onFulfilled, onRejected);
    };
    return builder;
  };

  const knex = (table) => builderFor(table);
  Object.assign(knex, builderFor(null));
  knex.transaction = (callback) => callback(knex);
  knex.ops = ops;
  return knex;
}

jest.mock('../knex/knex', () => mockKnexFactory());

const knex = require('../knex/knex');
const userModel = require('../models/user');

const membersOps = () => knex.ops.filter((op) => op.table === 'members');

describe('user model members rows for the supervisor raffle', () => {
  beforeEach(() => {
    knex.ops.length = 0;
  });

  describe('create', () => {
    it('Creating an association also inserts a members row with raffle off', async () => {
      await userModel.create({
        name: 'New club',
        digest: 'd',
        role: 'association',
        email: 'club@email.com',
      });

      const insert = membersOps().find((op) => op.method === 'insert');
      expect(insert.args[0]).toEqual({
        user_id: 11,
        members: 0,
        associations: 0,
        raffle: false,
      });
    });

    it('Creating other roles does not insert a members row', async () => {
      await userModel.create({
        name: 'Admin',
        digest: 'd',
        role: 'superuser',
        email: 'admin@email.com',
      });

      expect(membersOps()).toEqual([]);
    });
  });

  describe('update', () => {
    it('Changing a role to association inserts a members row with raffle off', async () => {
      await userModel.update({ id: 7 }, { name: 'Club', role: 'association' });

      const insert = membersOps().find((op) => op.method === 'insert');
      expect(insert.args[0]).toEqual({
        user_id: 7,
        members: 0,
        associations: 0,
        raffle: false,
      });
      // user_id is the primary key, so the insert ignores existing rows
      expect(membersOps().map((op) => op.method)).toEqual([
        'insert',
        'onConflict',
        'ignore',
      ]);
    });

    it('Changing away from association removes the members row', async () => {
      await userModel.update({ id: 7 }, { role: 'superuser' });

      const del = membersOps().find((op) => op.method === 'del');
      expect(del).toBeDefined();
      const where = membersOps().find((op) => op.method === 'where');
      expect(where.args).toEqual(['user_id', 7]);
    });

    it('Updates without a role leave the members row alone', async () => {
      await userModel.update({ id: 7 }, { name: 'Just renamed' });

      expect(membersOps()).toEqual([]);
    });
  });
});
