// Inserts a default members row for every association user that does not
// have one yet. The supervisor raffle picks its participants from the
// members table, so associations created before user creation started
// adding these rows automatically never appeared in the raffle (#521).
// Raffle defaults to off: some associations may have been left out on
// purpose, and each one should be enabled by a superuser after its member
// counts have been set on the raffle page.
const BACKFILL = `
  insert into members (user_id, members, associations, raffle)
  select "user".id, 0, 0, false
  from "user"
  left join members on members.user_id = "user".id
  where "user".role = 'association' and members.user_id is null
`;

exports.up = (knex) => knex.raw(BACKFILL);

// No-op on purpose. The backfilled rows cannot be told apart from rows a
// superuser configured by hand, so deleting anything here could wipe real
// data. Leaving the default rows in place is harmless: they are the state
// the fix intends anyway.
exports.down = async function () {};
