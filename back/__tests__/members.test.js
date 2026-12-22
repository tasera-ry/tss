/* eslint-env jest */
const supertest = require('supertest');
const app = require('../app.js');
const request = supertest(app);
const path = require('path');
const root = path.join(__dirname, '..');
const config = require(path.join(root, 'config', 'config'));
const jwt = require('jsonwebtoken');

const endpoint = '/api/members';

jest.mock('../models/user');
jest.mock('../models/members');
const userModel = require('../models/user');
const membersModel = require('../models/members');

const superuser = {
  name: 'admin',
  role: 'superuser',
  id: 'id123',
  email: 'usr@email.com',
  digest: 't',
};

const token = () => jwt.sign({ id: 'id123' }, config.jwt.secret);

describe(`${endpoint}`, () => {
  beforeEach(async () => {
    userModel.clear();
    membersModel.clear();
    await userModel.create(superuser);
  });

  describe('GET', () => {
    it('returns 404 when there are no members rows', async () => {
      const res = await request
        .get(endpoint)
        .set('Cookie', [`token=${token()}`]);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Unknown club');
    });

    it('returns every members row', async () => {
      await membersModel.create({ user_id: 7, members: 5, associations: 2, raffle: true });
      await membersModel.create({ user_id: 8, members: 0, associations: 0, raffle: false });

      const res = await request
        .get(endpoint)
        .set('Cookie', [`token=${token()}`]);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        { user_id: 7, members: 5, associations: 2, raffle: true },
        { user_id: 8, members: 0, associations: 0, raffle: false },
      ]);
    });

    it('returns the row of the requested user_id', async () => {
      await membersModel.create({ user_id: 7, members: 5, associations: 2, raffle: true });

      const res = await request
        .get(`${endpoint}/7`)
        .set('Cookie', [`token=${token()}`]);

      expect(res.status).toBe(200);
      expect(res.body).toEqual([{ user_id: 7, members: 5, associations: 2, raffle: true }]);
    });

    it('returns 404 for an unknown user_id', async () => {
      const res = await request
        .get(`${endpoint}/99`)
        .set('Cookie', [`token=${token()}`]);

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Unknown club');
    });
  });

  describe('PUT /:user_id', () => {
    it('rejects turning the raffle on while the member counts are still zero', async () => {
      await membersModel.create({ user_id: 7, members: 0, associations: 0, raffle: false });

      const res = await request
        .put(`${endpoint}/7`)
        .set('Cookie', [`token=${token()}`])
        .send({ raffle: true });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Raffle cannot be enabled before member counts are set');
      expect(await membersModel.read({ user_id: 7 })).toEqual([
        { user_id: 7, members: 0, associations: 0, raffle: false },
      ]);
    });

    it('rejects turning the raffle on when the stored counts are null', async () => {
      await membersModel.create({ user_id: 7, members: null, associations: null, raffle: false });

      const res = await request
        .put(`${endpoint}/7`)
        .set('Cookie', [`token=${token()}`])
        .send({ raffle: true });

      expect(res.status).toBe(400);
    });

    it('allows turning the raffle on when the same request sets the counts', async () => {
      await membersModel.create({ user_id: 7, members: 0, associations: 0, raffle: false });

      const res = await request
        .put(`${endpoint}/7`)
        .set('Cookie', [`token=${token()}`])
        .send({ raffle: true, members: 10, associations: 2 });

      expect(res.status).toBe(204);
      expect(await membersModel.read({ user_id: 7 })).toEqual([
        { user_id: 7, members: 10, associations: 2, raffle: true },
      ]);
    });

    it('allows turning the raffle on when the stored counts are set', async () => {
      await membersModel.create({ user_id: 7, members: 5, associations: 2, raffle: false });

      const res = await request
        .put(`${endpoint}/7`)
        .set('Cookie', [`token=${token()}`])
        .send({ raffle: true });

      expect(res.status).toBe(204);
      expect(await membersModel.read({ user_id: 7 })).toEqual([
        { user_id: 7, members: 5, associations: 2, raffle: true },
      ]);
    });

    it('allows turning the raffle off regardless of the counts', async () => {
      await membersModel.create({ user_id: 7, members: 0, associations: 0, raffle: false });

      const res = await request
        .put(`${endpoint}/7`)
        .set('Cookie', [`token=${token()}`])
        .send({ raffle: false });

      expect(res.status).toBe(204);
    });

    it('returns 404 for an unknown user_id', async () => {
      const res = await request
        .put(`${endpoint}/99`)
        .set('Cookie', [`token=${token()}`])
        .send({ raffle: false });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe('Unknown id');
    });
  });

  describe('POST', () => {
    it('requires the user_id query parameter', async () => {
      const res = await request
        .post(endpoint)
        .set('Cookie', [`token=${token()}`])
        .send({ members: 3, associations: 2 });

      expect(res.status).toBe(400);
    });

    it('stores the counts and returns the row with 201', async () => {
      const res = await request
        .post(`${endpoint}?user_id=7`)
        .set('Cookie', [`token=${token()}`])
        .send({ members: 3, associations: 2 });

      expect(res.status).toBe(201);
      expect(res.headers.location).toBe('/api/members/7');
      expect(res.body).toEqual([{ user_id: 7, members: 3, associations: 2 }]);
    });

    it('upserts the counts of an existing members row instead of failing on the primary key', async () => {
      await membersModel.create({ user_id: 7, members: 1, associations: 1, raffle: true });

      const res = await request
        .post(`${endpoint}?user_id=7`)
        .set('Cookie', [`token=${token()}`])
        .send({ members: 3, associations: 2 });

      expect(res.status).toBe(201);
      expect(res.body).toEqual([{ user_id: 7, members: 3, associations: 2, raffle: true }]);
      // The upsert must not add a second row for the user
      expect(await membersModel.read({})).toHaveLength(1);
    });
  });
});
