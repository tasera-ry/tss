const _ = require('lodash');

const path = require('path');
const root = path.join(__dirname, '..');
const knex = require(path.join(root, 'knex', 'knex'));

// create must not write raffle; update may.
const MEMBERS_FIELDS = ['user_id', 'members', 'associations'];
const MEMBERS_UPDATE_FIELDS = [...MEMBERS_FIELDS, 'raffle'];

const model = {
  create: async function ccreateMembers(membersInfo) {
    const members = _.pick(membersInfo, MEMBERS_FIELDS);

    return await knex.transaction(trx => {
      return trx
        .returning('user_id')
        .insert(members)
        .into('members')
        // Associations get their members row already when they are
        // created, so an insert here would hit the primary key. Turn it
        // into an upsert that updates the counts of the existing row.
        // raffle is not in MEMBERS_FIELDS, so the flag is never touched.
        .onConflict('user_id')
        .merge()
        .then(ids => {
          return ids;
        }).then(trx.commit)
        .catch(trx.rollback);
    });
  },

  read: async function readMembers(key, fields) {
    return knex('members')
      .join('user', 'members.user_id', 'user.id')
      .where(key)
      .select(fields)
      .orderBy('user_id');
  },

  update: async function updateMembers(current, update) {
    const members = _.pick(update, MEMBERS_UPDATE_FIELDS);

    //exists
    const id = await model
      .read(current, ['user_id'])
      .then(rows => rows[0]);

    if(!id) {
      const err = Error('Didn\'t identify id(s) to update');
      err.name = 'Unknown id';
      throw err;
    }

    return await knex.transaction(trx => {
      return trx('members')
        .where(id)
        .update(members);
    });
  }
};

module.exports = model;
