/**
 * A minimal in-memory fake of the knex builder used by the models, so model
 * unit tests can run without a database (CI has none) and can assert the
 * exact data the models hand to insert()/update()/del().
 *
 * It supports the subset of knex the models use:
 *   knex('table').where(keyOrCol, val).select(fields) (with .join/.leftJoin/.orderBy recorded but ignored)
 *   knex.from('table').where(...).select('col' | ['col', ...]) / .first(...cols) / .pluck('col')
 *   knex.transaction(trx => ...)
 *   trx('table').where(keyOrCol, val).update(data) / .del()
 *   trx.returning(cols).insert(rowOrRows).into('table').then(...) / .catch(...)
 *   insert(row).onConflict(col).ignore() / .merge(), turning it into an upsert
 *
 * Deviations from knex are avoided where it matters: an empty .update()
 * throws the same error knex would, an undefined where() binding throws
 * "Undefined binding(s) detected" instead of matching rows, queries
 * execute exactly once per chain, and where() comparisons are loose (==)
 * because Postgres compares values across types. Only real serial columns
 * (see ID_COLUMNS) get an id on insert; required foreign keys don't, so
 * an insert the database would reject fails in the fake too.
 *
 * Key names are allowed to be qualified ('track.id', 'members.user_id'),
 * matching how the services call the models; the table prefix is stripped.
 */

const _ = require('lodash');

// Real autoincrement columns, mirroring the migrations' increments().
// Key columns that are required foreign keys (members.user_id,
// range_supervision.scheduled_range_supervision_id, ...) are
// deliberately NOT here: the real database rejects an insert that
// omits them instead of generating a value, and the fake must not
// make such an insert pass.
const ID_COLUMNS = {
  devices: 'id',
  info_messages: 'id',
  range: 'id',
  range_reservation: 'id',
  range_supervision_history: 'id',
  scheduled_range_supervision: 'id',
  track: 'id',
  track_reservation: 'id',
  track_section: 'id',
  track_supervision_history: 'id',
  user: 'id',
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
  const tables = {};  // { tableName: [row, ...] }
  const queries = []; // log of every executed statement

  function rowsOf(table) {
    if (!tables[table]) tables[table] = [];
    return tables[table];
  }

  // Postgres assigns serial ids above every id already stored in the
  // table, including ids that were inserted explicitly.
  function nextId(table) {
    const idColumn = ID_COLUMNS[table];
    const max = rowsOf(table).reduce(
      (highest, row) => Math.max(highest, Number(row[idColumn]) || 0),
      0
    );
    return max + 1;
  }

  // Normalizes the where state into a plain object. Supports knex's
  // where(object), where('col', value) and where('col', operator, value)
  // forms; anything else is a programming error and must not pass silently.
  // Like knex, an undefined binding is rejected instead of matching rows.
  function normalizeWhere(state) {
    const where = state.where;
    let normalized;
    if (typeof where === 'string') {
      normalized = { [normalize(where)]: state.whereValue };
    } else if (where === null || where === undefined) {
      normalized = {};
    } else if (typeof where === 'object') {
      normalized = _.mapKeys(where, (_value, key) => normalize(key));
    } else {
      throw new Error('fakeKnex: unsupported where() arguments');
    }

    Object.keys(normalized).forEach((key) => {
      if (normalized[key] === undefined) {
        throw new Error(`Undefined binding(s) detected: undefined value in where("${key}")`);
      }
    });

    return normalized;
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
      onConflict: state.onConflict,
      onConflictAction: state.onConflictAction,
    };
    queries.push(record);

    if (!state.op || state.op === 'select') {
      let rows = rowsOf(table).filter((row) => matches(row, where));
      // An empty column list means '*' in knex.
      if (state.fields && state.fields.length > 0) {
        rows = rows.map((row) => {
          const out = {};
          state.fields.forEach((field) => {
            const name = normalize(field);
            if (name in row) out[name] = row[name];
          });
          return out;
        });
      }
      let result = rows.map((row) => ({ ...row }));
      if (state.pluck) {
        const name = normalize(state.pluck);
        result = result.map((row) => row[name]);
      }
      // first() resolves to the first row (or undefined), like knex.
      if (state.first) {
        result = result[0];
      }
      return Promise.resolve(result);
    }

    if (state.op === 'insert') {
      // knex accepts a single row or an array of rows. An empty object
      // compiles to `default values`; the fake stores an empty row and
      // lets Postgres' column defaults stand in, so only real serial
      // columns get an id.
      const rows = (Array.isArray(state.data) ? state.data : [state.data]).map((data) => {
        // onConflict(column) turns the insert into an upsert. Like knex,
        // it must be terminated with an action.
        if (state.onConflict && !state.onConflictAction) {
          throw new Error('fakeKnex: onConflict() without a terminating ignore()/merge()');
        }
        const conflictKeys = state.onConflict
          ? (Array.isArray(state.onConflict) ? state.onConflict : [state.onConflict]).map(normalize)
          : [];
        const existing = state.onConflict
          ? rowsOf(table).find((stored) =>
              conflictKeys.every((key) => stored[key] == data[key]))
          : undefined;
        if (existing) {
          if (state.onConflictAction === 'ignore') {
            // ON CONFLICT DO NOTHING: the row is not stored and, like
            // Postgres, produces no row for .returning().
            return null;
          }
          // ON CONFLICT DO UPDATE: the proposed row (or the columns given
          // to merge()) is merged into the stored row.
          const mergeData = Array.isArray(state.mergeData)
            ? _.pick(data, state.mergeData.map(normalize))
            : (state.mergeData || data);
          Object.assign(existing, mergeData);
          return existing;
        }
        const row = { ...data };
        const idColumn = ID_COLUMNS[table];
        if (idColumn && row[idColumn] === undefined) {
          row[idColumn] = nextId(table);
        }
        rowsOf(table).push(row);
        return row;
      }).filter((row) => row !== null);
      if (state.returning) {
        const cols = Array.isArray(state.returning) ? state.returning : [state.returning];
        return Promise.resolve(rows.map((row) => _.pick(row, cols.map(normalize))));
      }
      return Promise.resolve(rows);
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
      pluck: null,
      first: false,
      onConflict: null,
      onConflictAction: null,
      mergeData: null,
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

    // where(object), where(column, value) or where(column, operator, value);
    // only equality is emulated, so an operator is dropped and the compared
    // value is always the last argument.
    builder.where = function (column, ...args) {
      state.where = column;
      state.whereValue = args.length === 0 ? undefined : args[args.length - 1];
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
    // onConflict(column) must be terminated with ignore() or merge(),
    // like knex; the conflict is resolved against the stored rows when
    // the insert executes.
    builder.onConflict = (columns) => {
      state.onConflict = columns;
      return builder;
    };
    builder.ignore = () => {
      state.onConflictAction = 'ignore';
      return builder;
    };
    builder.merge = (columns) => {
      state.onConflictAction = 'merge';
      state.mergeData = columns || null;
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
    // select('a', 'b'), select(['a', 'b']) or select('a'); no arguments
    // or an empty list mean '*'.
    builder.select = function (...columns) {
      const list = columns.length === 1 ? columns[0] : columns;
      state.fields = list === undefined ? null : Array.isArray(list) ? list : [list];
      return builder;
    };
    builder.first = function (...columns) {
      state.first = true;
      if (columns.length) {
        builder.select(...columns);
      }
      return builder;
    };
    builder.pluck = (column) => {
      state.pluck = column;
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
      'select', 'join', 'leftJoin', 'orderBy', 'first', 'pluck',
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
    queries.length = 0;
  };

  return knex;
}

module.exports = { createFakeKnex };
