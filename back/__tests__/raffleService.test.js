/* eslint-env jest */
// The raffle service only reads the raffle participants from the members
// model, so the model is mocked with the in-memory table.
jest.mock('../models/members');

const membersModel = require('../models/members');
const raffle = require('../services/raffle');

const club = (user_id, members, associations, inRaffle) => ({
  user_id,
  name: `Club ${user_id}`,
  members,
  associations,
  raffle: inRaffle === undefined ? true : inRaffle,
});

// Dates at local noon: the service classifies them with
// new Date(date).getDay(), and noon keeps the weekday the same in every
// timezone the tests may run in. 19.12.2026 is a Saturday.
const SATURDAY = '2026-12-19T12:00:00';
const WEEKDAYS = [
  '2026-12-21T12:00:00',
  '2026-12-22T12:00:00',
  '2026-12-23T12:00:00',
];

describe('services/raffle', () => {
  beforeEach(() => {
    membersModel.clear();
  });

  describe('create', () => {
    it('skips clubs whose member counts are still zero', async () => {
      await membersModel.create(club(1, 10, 5));
      await membersModel.create(club(2, 0, 0));
      await membersModel.create(club(3, 5, 0));
      await membersModel.create(club(4, null, null));

      const result = await raffle.create({ dates: [SATURDAY, ...WEEKDAYS] });

      expect(result.raffle).toHaveLength(4);
      const counts = {};
      result.raffle.forEach((row) => {
        counts[row.user_id] = (counts[row.user_id] || 0) + 1;
      });
      // Clubs 2 and 4 cannot be placed without member counts, so the
      // four dates are divided between clubs 1 and 3.
      expect(counts).toEqual({ 1: 3, 3: 1 });
    });

    it('returns an empty raffle when every club has zero counts', async () => {
      await membersModel.create(club(1, 0, 0));

      const result = await raffle.create({ dates: [SATURDAY, ...WEEKDAYS] });

      expect(result).toEqual({ raffle: [] });
    });

    it('returns an empty raffle when no club is in the raffle', async () => {
      await membersModel.create(club(1, 10, 5, false));

      const result = await raffle.create({ dates: [SATURDAY, ...WEEKDAYS] });

      expect(result).toEqual({ raffle: [] });
    });
  });
});
