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
const SUNDAY = '2026-12-20T12:00:00';
const WEEKDAYS = [
  '2026-12-21T12:00:00',
  '2026-12-22T12:00:00',
  '2026-12-23T12:00:00',
];
// Enough weekday dates that the raffle has to trim and rebalance the
// initial allocation between the clubs (21-25.12. and 28-31.12.2026,
// 1.1.2027 and 4-5.1.2027 are weekdays).
const MANY_WEEKDAYS = [
  ...WEEKDAYS,
  '2026-12-24T12:00:00',
  '2026-12-25T12:00:00',
  '2026-12-28T12:00:00',
  '2026-12-29T12:00:00',
  '2026-12-30T12:00:00',
  '2026-12-31T12:00:00',
  '2027-01-01T12:00:00',
  '2027-01-04T12:00:00',
  '2027-01-05T12:00:00',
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

    it('returns an empty raffle when there are no dates', async () => {
      await membersModel.create(club(1, 10, 5));

      const result = await raffle.create({ dates: [] });

      expect(result).toEqual({ raffle: [] });
    });

    it('balances a full raffle without dividing by zero or losing dates', async () => {
      // Enough clubs that the initial allocation has to be trimmed and
      // redistributed, including clubs at both zero counts and nulls.
      await membersModel.create(club(1, 3, 1));
      await membersModel.create(club(2, 0, 0));
      await membersModel.create(club(3, 1, 0));
      await membersModel.create(club(4, 2, 0));
      await membersModel.create(club(5, 1, 1));
      await membersModel.create(club(6, 4, 0));
      await membersModel.create(club(7, 0, 1));
      await membersModel.create(club(8, 5, 2));
      await membersModel.create(club(9, null, null));
      await membersModel.create(club(10, 2, 2));

      const dates = [SATURDAY, SUNDAY, ...MANY_WEEKDAYS];
      const result = await raffle.create({ dates });

      // The results may land on any club and in any order (the raffle
      // shuffles), but the structure must hold: every date is raffled
      // exactly once, and only to clubs that have member counts.
      expect(result.raffle).toHaveLength(dates.length);
      expect(result.raffle.map((row) => row.date).sort()).toEqual([...dates].sort());
      const valid = new Set([1, 3, 4, 5, 6, 7, 8, 10]);
      result.raffle.forEach((row) => {
        expect(valid.has(row.user_id)).toBe(true);
        expect(row.name).toBe(`Club ${row.user_id}`);
        expect(row.range_id).toBe(1);
      });
    });

    it('trims weekend oversupply and tops up missing weekday supervisions', async () => {
      // Three equally large clubs round to one weekend supervision each,
      // so one has to be trimmed away; the four weekdays round to one
      // each, so one more has to be added.
      await membersModel.create(club(1, 33, 0));
      await membersModel.create(club(2, 33, 0));
      await membersModel.create(club(3, 33, 0));

      const dates = [SATURDAY, SUNDAY, ...MANY_WEEKDAYS.slice(0, 4)];
      const result = await raffle.create({ dates });

      expect(result.raffle).toHaveLength(dates.length);
      expect(result.raffle.map((row) => row.date).sort()).toEqual([...dates].sort());
      const counts = {};
      result.raffle.forEach((row) => {
        counts[row.user_id] = (counts[row.user_id] || 0) + 1;
      });
      // 2 weekend + 4 weekday supervisions split between the clubs so
      // that every club takes part (the minimum of one weekday shift)
      expect(Object.keys(counts).sort()).toEqual(['1', '2', '3']);
    });
  });
});
