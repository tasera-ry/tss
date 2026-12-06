// Inserts a default members row for every association user that does not
// have one yet. The supervisor raffle picks its participants from the
// members table, so associations created before user creation started
// adding these rows automatically never appeared in the raffle (#521).
const BACKFILL = `
  insert into members (user_id, members, associations, raffle)
  select "user".id, 0, 0, true
  from "user"
  left join members on members.user_id = "user".id
  where "user".role = 'association' and members.user_id is null
`;

exports.up = (knex) => knex.raw(BACKFILL);

// Removes the rows that are still in their backfilled default state.
// Rows with other values were configured by a superuser and are kept.
exports.down = (knex) =>
  knex('members')
    .where({ members: 0, associations: 0, raffle: true })
    .whereIn('user_id', knex('user').where({ role: 'association' }).select('id'))
    .del();
