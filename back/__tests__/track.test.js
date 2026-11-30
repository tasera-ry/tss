/* eslint-env jest */
const supertest = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../models/track');
jest.mock('../models/user');

const app = require('../app.js');
const config = require('../config/config');
const trackModel = require('../models/track');
const userModel = require('../models/user');

const request = supertest(app);

describe('/api/track writes (#462)', () => {
  const as = id => [`token=${jwt.sign({ id }, config.jwt.secret)}`];
  const admin = as('admin');
  const newTrack = {
    range_id: 1,
    name: 'Rata 8',
    description: '10m ilma-aserata',
    short_description: '10m ilma',
    lane_count: 12,
  };

  beforeEach(async () => {
    jest.resetAllMocks();
    userModel.clear();
    await userModel.create({ id: 'admin', name: 'admin', role: 'superuser' });
    await userModel.create({ id: 'club', name: 'club', role: 'association' });
    trackModel.create.mockResolvedValue(8);
    trackModel.read.mockResolvedValue([{ id: 8, ...newTrack }]);
  });

  describe('POST', () => {
    it('adds a track with the lanes for its first section', async () => {
      const res = await request.post('/api/track').set('Cookie', admin).send(newTrack);

      expect(res.status).toBe(201);
      expect(trackModel.create).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Rata 8', lane_count: 12,
      }));
    });

    it('refuses a track without lanes: every track needs a section', async () => {
      for (const lanes of [undefined, 0, 'many']) {
        const res = await request.post('/api/track').set('Cookie', admin)
          .send({ ...newTrack, lane_count: lanes });
        expect(res.status).toBe(400);
      }
      expect(trackModel.create).not.toHaveBeenCalled();
    });

    it('is for admins only', async () => {
      const res = await request.post('/api/track').set('Cookie', as('club')).send(newTrack);
      expect(res.status).toBe(403);
    });
  });

  describe('DELETE', () => {
    it('deletes a track that was never used', async () => {
      trackModel.delete.mockResolvedValue([1]);
      const res = await request.delete('/api/track/8').set('Cookie', admin);

      expect(res.status).toBe(204);
    });

    it('explains why a track in use cannot be deleted', async () => {
      trackModel.delete.mockRejectedValue(Object.assign(new Error('fk'), { code: '23503' }));
      const res = await request.delete('/api/track/1').set('Cookie', admin);

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('A track that has been in use cannot be deleted');
    });

    it('is for admins only', async () => {
      const res = await request.delete('/api/track/8').set('Cookie', as('club'));
      expect(res.status).toBe(403);
      expect(trackModel.delete).not.toHaveBeenCalled();
    });
  });
});
