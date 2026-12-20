// In-memory stand-in for the pending_emails table
let mockRows = [];

jest.mock('../knex/knex', () => () => {
  let filter = () => true;
  let deleting = false;
  const query = {
    where: (conditions) => {
      filter = (row) => Object.entries(conditions).every(([key, value]) => row[key] === value);
      return query;
    },
    first: async () => mockRows.find(filter),
    del: () => {
      deleting = true;
      return query;
    },
    insert: async (row) => {
      mockRows.push(row);
    },
    then: (resolve) => {
      if (deleting) mockRows = mockRows.filter((row) => !filter(row));
      resolve();
    },
  };
  return query;
});

const pendingEmails = require('../models/pendingEmails');

const A = 1;
const B = 2;
const SHIFT = 7;

const queue = async (...messages) => {
  for (const [message, user] of messages) {
    await pendingEmails.add(message, user, SHIFT);
  }
  return mockRows.map((row) => [row.message_type, row.user_id]);
};

describe('pendingEmails.add()', () => {
  beforeEach(() => {
    mockRows = [];
  });

  test.each([
    ['assigned + update keeps assigned', ['assigned', 'update'], ['assigned']],
    ['assigned + cancelled sends nothing', ['assigned', 'cancelled'], []],
    ['update + cancelled becomes cancelled', ['update', 'cancelled'], ['cancelled']],
    ['cancelled + assigned becomes update', ['cancelled', 'assigned'], ['update']],
  ])('%s', async (_, messages, expected) => {
    const rows = await queue(...messages.map((message) => [message, A]));

    expect(rows).toEqual(expected.map((message) => [message, A]));
  });

  test('a known shift moved A -> B -> A -> B still tells A it was cancelled', async () => {
    const rows = await queue(
      ['cancelled', A], ['assigned', B],
      ['cancelled', B], ['assigned', A],
      ['cancelled', A], ['assigned', B],
    );

    expect(rows).toEqual([['cancelled', A], ['assigned', B]]);
  });
});
