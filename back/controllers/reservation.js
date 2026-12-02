const path = require('path');
const { email } = require('../mailer');
const root = path.join(__dirname, '..');
const middlewares = require(path.join(root, 'middlewares'));
const validators = require(path.join(root, 'validators'));
const knex = require('../knex/knex');

async function createReservation(request, response) {
  return response
    .status(201)
    .send(response.locals.queryResult);
}

async function readReservation(request, response) {
  return response
    .status(200)
    .send(response.locals.queryResult);
}

async function readReservationStrict(request, response) {
  if (response.locals.queryResult.length === 0) {
    return response
      .status(404)
      .send({
        error: 'Query didn\'t match a reservation'
      });
  }

  return response
    .status(200)
    .send(response.locals.queryResult);
}

async function updateReservation(request, response) {
  try {
    if (
      request.body &&
      request.body.scheduleId &&
      (request.body.supervisor !== undefined || request.body.originalSupervisor !== undefined)
    ) {
      const existingSchedule = await knex('scheduled_range_supervision')
        .select('association_id')
        .where({ id: request.body.scheduleId })
        .first();
      const previousSupervisor = existingSchedule ? existingSchedule.association_id : null;
      const newSupervisor = request.body.supervisor || null;

      if (newSupervisor || previousSupervisor) {
        const emailOptions = {
          reservationId: request.params.id,
          scheduleId: request.body.scheduleId,
        };

        // send update email to supervisor associations
        if (Number(previousSupervisor) !== Number(newSupervisor)) {
          // notify new supervisor about assigned supervision
          if (newSupervisor) {
            email('assigned', newSupervisor, emailOptions);
          }
          // notify old supervisor that their supervision cancelled
          if (previousSupervisor) {
            email('cancelled', previousSupervisor, emailOptions);
          }
        } else if (newSupervisor) {
          // if supervisor was not changed
          email('update', newSupervisor, emailOptions);
        }
      }
    }
  } catch (error) {
    // The reservation is already saved, so an email problem must not break the response
    console.error('Error when sending the reservation emails:', error);
  }

  return response
    .status(204)
    .send();
}


async function deleteReservation(request, response) {

  if (response.locals.queryResult === 0) {
    return response
      .status(404)
      .send({
        error: `No reservation exists matching id ${response.locals.matched.id}`
      });
  }

  return response
    .status(204)
    .send();
}

module.exports = {
  create: [
    validators.reservation.create
    , middlewares.reservation.create
    , createReservation
  ]
  , read: [
    validators.reservation.read
    , middlewares.reservation.read
    , readReservation
  ]
  , readStrict: [
    validators.reservation.readStrict
    , middlewares.reservation.read
    , readReservationStrict
  ]
  , update: [
    validators.reservation.update
    , middlewares.reservation.update
    , updateReservation
  ]
  , delete: [
    validators.reservation.delete
    , middlewares.reservation.delete
    , deleteReservation
  ]
};
