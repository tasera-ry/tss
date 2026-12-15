/* eslint-env jest */

// Mock members model with an in-memory table, mirroring the user mock.
// The stored rows behave like the real table: create upserts on the
// user_id primary key and update throws for unknown ids.
const rows = [];

const matches = (row, key) =>
  Object.keys(key).every((column) => row[column] == key[column]);

const model = {
  create: async (row) => {
    const existing = rows.find((stored) => stored.user_id == row.user_id);
    if (existing) {
      // The real model upserts with onConflict('user_id').merge()
      Object.assign(existing, row);
      return [{ user_id: existing.user_id }];
    }
    rows.push({ ...row });
    return [{ user_id: row.user_id }];
  },

  read: async (key) => rows.filter((row) => matches(row, key)),

  update: async (key, updates) => {
    const stored = rows.filter((row) => matches(row, key));
    if (stored.length === 0) {
      const err = Error('Didn\'t identify id(s) to update');
      err.name = 'Unknown id';
      throw err;
    }
    stored.forEach((row) => Object.assign(row, updates));
    return stored.length;
  },

  clear: () => (rows.length = 0),
};

module.exports = model;
