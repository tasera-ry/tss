const path = require('path');
const root = path.join(__dirname, '..');
const models = require(path.join(root, 'models'));
const reservationModel = models.reservation;
const scheduleModel = models.schedule;
const rangeSupervisionModel = models.rangeSupervision;
const rangeModel = models.range;

const DEFAULT_OPENING_HOURS = {
  weekend: { open: '10:00', close: '16:00' },
  weekdays: { open: '17:00', close: '20:00' }
};
const DEFAULT_RANGE_SUPERVISOR_STATE = 'not confirmed';
const DEFAULT_RANGE_AVAILABE = true;

/* Set the supervisors to database according to the raffle results */
async function setSupervisors(raffleResults) {
  const setSingleSupervisor = async (rangeId, associationId, date) => {
    const rangeReservationId = await updateOrCreateRangeReservation(date, rangeId);
    const { scheduleId, previousAssociationId } =
      await updateOrCreateScheduledRangeSupervision(
        rangeReservationId,
        date,
        associationId
      );
    await updateOrCreateRangeSupervision(scheduleId);

    // Return what is needed for sending the "assigned" and "cancelled" emails
    return { associationId, previousAssociationId, scheduleId, date };
  };

  const range_id = await getRangeId();
  const settledResults = await Promise.allSettled(raffleResults.map(async result => {
    const { association_id, date } = result;
    return await setSingleSupervisor(range_id, association_id, date);
  }));

  const assignedSupervisions = [];
  const errors = [];
  
  const failedDates = [];

  settledResults.forEach((settled, index) => {
    if (settled.status === 'fulfilled') {
      assignedSupervisions.push(settled.value);
    } else {
      console.error('Failed to set raffled supervisor:', settled.reason);
      errors.push(settled.reason);
      failedDates.push(raffleResults[index].date);
    }
  });
  if (raffleResults.length > 0 && assignedSupervisions.length === 0) {
    throw errors[0];
  }

  return { assignedSupervisions, failedDates };
}

// Helper functions

const getRangeId = async () => {
  // There is only one shooting range
  return (await rangeModel.readAllRanges())[0].id;
};

const getRangeReservationId = async (date, rangeId) => {
  const fields = ['id'];
  const searchKey = { date, range_id: rangeId };

  const rangeReservation = await reservationModel.read(searchKey, fields);
  if (rangeReservation.length === 0) return undefined;

  const { id } = rangeReservation[0];
  return id;
};

const updateOrCreateRangeReservation = async (date, rangeId) => {
  const rangeReservationId = await getRangeReservationId(date, rangeId);
  if (!rangeReservationId) {
    const newRangeReservation = {
      date, available: DEFAULT_RANGE_AVAILABE,
      range_id: rangeId
    };
    const { id } = (await reservationModel.create(newRangeReservation))[0];
    return id;
  }

  await reservationModel.update({ id: rangeReservationId }, { available: 'true' });
  return rangeReservationId;
};

const getScheduledRangeSupervisionId = async (rangeReservationId) => {
  const fields = ['id'];
  const searchKey = { range_reservation_id: rangeReservationId };
  const scheduledRangeSupervision = await models.schedule.read(searchKey, fields);
  if (scheduledRangeSupervision.length === 0) return undefined;
  const { id } = scheduledRangeSupervision[0];

  return id;
};

const getOpeningHours = (weekday) => {
  const SATURDAY = 6;
  const SUNDAY = 0;
  if (weekday === SATURDAY || weekday === SUNDAY) {
    return DEFAULT_OPENING_HOURS['weekend'];
  }
  else {
    return DEFAULT_OPENING_HOURS['weekdays'];
  }
};

const updateOrCreateScheduledRangeSupervision = async (
  rangeReservationId,
  date,
  associationId) => {
  const existingSupervisions = await scheduleModel.read({ range_reservation_id: rangeReservationId });
  const existing = existingSupervisions[0];

  const weekday = new Date(date).getDay();
  const openingHours = getOpeningHours(weekday);

  const scheduledRangeSupervision = {
    ...openingHours,
    association_id: associationId,
    range_reservation_id: rangeReservationId
  };

  if (!existing) {
    const { id } = (await scheduleModel.create(scheduledRangeSupervision))[0];
    return {
      scheduleId: id,
      previousAssociationId: null
    }
  }

  await scheduleModel.update(
    { id: existing.id },
    scheduledRangeSupervision
  );

  return {
    scheduleId: existing.id,
    previousAssociationId: existing.association_id
  }
};

const updateOrCreateRangeSupervision = async (scheduledRangeSupervisionId) => {
  const rangeSupervision = {
    scheduled_range_supervision_id: scheduledRangeSupervisionId,
    range_supervisor: DEFAULT_RANGE_SUPERVISOR_STATE
  };

  const rangeSupervisionDoesntExist =
    (await rangeSupervisionModel
      .read({ scheduled_range_supervision_id: scheduledRangeSupervisionId }, []))
      .length === 0;
  if (rangeSupervisionDoesntExist) {
    await rangeSupervisionModel.create(rangeSupervision);
    return;
  }

  await rangeSupervisionModel.update(
    { scheduled_range_supervision_id: scheduledRangeSupervisionId },
    rangeSupervision
  );
  return;
};

const service = {
  set: setSupervisors,
  updateOrCreateScheduledRangeSupervision
};

module.exports = service;