/**
 * A minimal in-memory fake of the knex builder used by the models, so model
 * unit tests can run without a database (CI has none) and can assert the
 * exact data the models hand to insert()/update()/del().
 *
 * It supports the subset of knex the models use:
 *   knex('table').where(keyOrCol, val).select(fields) (with .join/.leftJoin/.orderBy recorded but ignored)
 *   knex.from('table').where(...).select(...)
 *   knex.transaction(trx => ...)
 *   trx('table').where(keyOrCol, val).update(data) / .del()
 *   trx.returning(cols).insert(data).into('table').then(...) / .catch(...)
 *
 * Deviations from knex are avoided where it matters: an empty .update() or
 * .insert() throws the same error knex would, queries execute exactly once
 * per chain, and where() comparisons are loose (==) because Postgres
 * compares values across types.
 *
 * Key names are allowed to be qualified ('track.id', 'members.user_id'),
 * matching how the services call the models; the table prefix is stripped.
 */

const _ = require('lodash');

// Autoincrement column per table, mirroring the migrations.
const ID_COLUMNS = {
  devices: 'id',
  user: 'id',
  association: 'user_id',
  association_rangeofficers: 'rangeofficer_id',
  track: 'id',
  members: 'user_id',
  range_supervision: 'scheduled_range_supervision_id',
  track_supervision: 'scheduled_range_supervision_id',
};

// Strip the table qualifier from a key or field name ('track.id' -> 'id').
function normalize(name) {
  return typeof name === 'string' && name.indexOf('.') !== -1
    ? name.slice(name.lastIndexOf('.') + 1)
    : name;
}

// Loose equality on purpose: Postgres compares values across types, and
// route params arrive as strings ('1') while rows hold integers.
function matches(row, where) {
  return Object.keys(where).every((key) => row[normalize(key)] == where[key]);
}

function createFakeKnex() {
  const tables = {};   // { tableName: [row, ...] }
  const counters = {}; // { tableName: lastAssignedId }
  const queries = [];  // log of every executed statement

  function rowsOf(table) {
    if (!tables[table]) tables[table] = [];
    return tables[table];
  }

  function nextId(table) {
    counters[table] = (counters[table] || 0) + 1;
    return counters[table];
  }

  // Normalizes the where state into a plain object. Supports knex's
  // where(object), where('col', value) and where('col', operator, value)
  // forms; anything else is a programming error and must not pass silently.
  function normalizeWhere(state) {
    const where = state.where;
    if (typeof where === 'string') {
      return { [normalize(where)]: state.whereValue };
    }
    if (where === null || where === undefined) {
      return {};
    }
    if (typeof where === 'object') {
      return _.mapKeys(where, (_value, key) => normalize(key));
    }
    throw new Error('fakeKnex: unsupported where() arguments');
  }

  // Executes the statement captured in a builder's state.
  function execute(state) {
    const table = state.table;
    const where = normalizeWhere(state);
    const record = {
      table,
      op: state.op || 'select',
      where,
      data: state.data,
      returning: state.returning,
    };
    queries.push(record);

    if (!state.op || state.op === 'select') {
      let rows = rowsOf(table).filter((row) => matches(row, where));
      if (Array.isArray(state.fields)) {
        rows = rows.map((row) => {
          const out = {};
          state.fields.forEach((field) => {
            const name = normalize(field);
            if (name in row) out[name] = row[name];
          });
          return out;
        });
      }
      return Promise.resolve(rows.map((row) => ({ ...row })));
    }

    if (state.op === 'insert') {
      if (!state.data || typeof state.data !== 'object' || Object.keys(state.data).length === 0) {
        return Promise.reject(new Error('Empty .insert() call detected!'));
      }
      const row = { ...state.data };
      const idColumn = ID_COLUMNS[table];
      if (idColumn && row[idColumn] === undefined) {
        row[idColumn] = nextId(table);
      }
      rowsOf(table).push(row);
      if (state.returning) {
        const cols = Array.isArray(state.returning) ? state.returning : [state.returning];
        return Promise.resolve([_.pick(row, cols.map(normalize))]);
      }
      return Promise.resolve([row]);
    }

    if (state.op === 'update') {
      // Real knex throws at compile time on an empty update.
      if (!state.data || typeof state.data !== 'object' || Object.keys(state.data).length === 0) {
        return Promise.reject(new Error('Empty .update() call detected!'));
      }
      const targets = rowsOf(table).filter((row) => matches(row, where));
      targets.forEach((row) => Object.assign(row, state.data));
      return Promise.resolve(targets.length);
    }

    if (state.op === 'delete') {
      const stored = rowsOf(table);
      const removed = stored.filter((row) => matches(row, where));
      tables[table] = stored.filter((row) => !matches(row, where));
      return Promise.resolve(removed.length);
    }

    return Promise.reject(new Error(`fakeKnex: unsupported op ${state.op}`));
  }

  // A chainable, thenable query builder for a single statement. Chain
  // methods mutate the builder's state and return it, so both
  // `.returning(...).insert(...).into(...).then(...)` and
  // `.where(...).update(...)` work like knex. The query runs exactly once:
  // the execution promise is memoized on the first then()/catch().
  function makeBuilder(initialTable) {
    const state = {
      table: initialTable || null,
      op: null,
      data: null,
      where: null,
      whereValue: null,
      returning: null,
      fields: null,
    };

    const builder = {
      _state: state,
      _promise: null,
    };

    function run() {
      if (!builder._promise) {
        let promise;
        try {
          promise = Promise.resolve(execute(state));
        } catch (err) {
          promise = Promise.reject(err);
        }
        builder._promise = promise;
      }
      return builder._promise;
    }

    // where(object), where('col', value) or where('col', operator, value);
    // only equality is emulated.
    builder.where = function (key, value, operator) {
      if (value === undefined) {
        state.where = key;
      } else {
        state.where = key;
        state.whereValue = operator !== undefined ? operator : value;
      }
      return builder;
    };
    builder.returning = (cols) => {
      state.returning = cols;
      return builder;
    };
    builder.insert = (data) => {
      state.op = 'insert';
      state.data = data;
      return builder;
    };
    builder.update = (data) => {
      state.op = 'update';
      state.data = data;
      return builder;
    };
    builder.del = () => {
      state.op = 'delete';
      return builder;
    };
    builder.into = (table) => {
      state.table = table;
      return builder;
    };
    builder.select = (fields) => {
      state.fields = fields;
      return builder;
    };
    // Recorded but not emulated; reads are filtered on the flat merged row.
    builder.join = () => builder;
    builder.leftJoin = () => builder;
    builder.orderBy = () => builder;
    builder.from = (table) => {
      state.table = table;
      return builder;
    };

    builder.then = (onFulfilled, onRejected) => run().then(onFulfilled, onRejected);
    builder.catch = (onRejected) => run().catch(onRejected);

    return builder;
  }

  // knex/trx is callable ('table') and exposes the builder methods. Unlike a
  // chain builder, every method call on the root spawns a fresh builder, so
  // statements never share state (knex's root client behaves the same way).
  function makeRoot() {
    const root = function (table) {
      return makeBuilder(table);
    };

    const methods = [
      'from', 'where', 'returning', 'insert', 'update', 'del', 'into',
      'select', 'join', 'leftJoin', 'orderBy',
    ];
    methods.forEach((method) => {
      root[method] = (...args) => {
        const builder = makeBuilder();
        builder[method](...args);
        return builder;
      };
    });

    return root;
  }

  const knex = makeRoot();

  knex.transaction = (callback) => {
    const trx = makeRoot();
    // Like knex: commit resolves the transaction with the given value,
    // rollback rejects it with the given error.
    trx.commit = (value) => value;
    trx.rollback = (err) => {
      throw err;
    };
    return Promise.resolve().then(() => callback(trx));
  };

  // Test helpers, inspected directly by the tests.
  knex.rows = (table) => rowsOf(table).map((row) => ({ ...row }));
  knex.queries = () => queries.map((q) => ({ ...q }));
  knex.clear = () => {
    Object.keys(tables).forEach((t) => delete tables[t]);
    Object.keys(counters).forEach((t) => delete counters[t]);
    queries.length = 0;
  };

  return knex;
}

module.exports = { createFakeKnex };
