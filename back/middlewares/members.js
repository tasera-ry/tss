const path = require('path');
const root = path.join(__dirname, '..');
const services = require(path.join(root, 'services'));
//const validators = require(path.join(root, 'validators'));
const _ = require('lodash');

const serviceCalls = {
  create: async function createMembers(request, response, next) {
    // The validator stores the user_id (a query parameter) and the
    // counts (the request body) in separate locals.
    const info = { ...response.locals.user_id, ...response.locals.updates };
    let stored;

    try {
      stored = await services.members.create(info);
    }
    catch(e) {
      return next(e);
    }

    const user_id = stored.user_id;

    try {
      response.locals.queryResult = await services.members.read({'user_id': user_id});
    }
    catch(e) {
      return next(e);
    }

    response.set('Location', `/api/members/${user_id}`);
    return next();
  },
  read: async function readMembers(request, response, next) {
    const query = response.locals.query;

    try {
      response.locals.queryResult = await services.members.read(query, []);
    }
    catch(e) {
      return next(e);
    }

    return next();
  },
  update: async function updateMembers(request, response, next) {
    const user_id = response.locals.user_id;
    const updates = response.locals.updates;
    try {
      // The raffle divides the supervisions by a club's member counts, so
      // a club cannot take part before a superuser has set them. Block
      // turning the raffle on while the counts are still zero, counting
      // in both what this request provides and what is already stored.
      if (updates.raffle === true) {
        const current = (await services.members.read(user_id))[0];
        if (current) {
          const members = updates.members ?? current.members ?? 0;
          const associations = updates.associations ?? current.associations ?? 0;
          if (members + associations <= 0) {
            return response
              .status(400)
              .send({
                error: 'Raffle cannot be enabled before member counts are set'
              });
          }
        }
      }

      response.locals.queryResult = await services.members.update(user_id, updates);
    } catch(e) {
      if(e.name === 'Unknown id') {
        return response
          .status(404)
          .send({
            error: e.name
          });
      }
      return next(e);
    }

    return next();
  }
};

module.exports = serviceCalls;
