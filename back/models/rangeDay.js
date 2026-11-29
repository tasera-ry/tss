const path = require('path');
const root = path.join(__dirname, '..');
const knex = require(path.join(root, 'knex', 'knex'));
const nextRangeSupervision = require(path.join(root, 'knex', 'rangeOfficerRule'));

/** A refusal the service answers with its status; it rolls the save back. */
function refusal(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const model = {
  /**
   * Write the range's settings to each day in one transaction (#463). A day
   * without rows gets them, closed and 17–20 as the old scheduling page did.
   *
   * @param {object} write - { dates, changes: { available?, open?, close?,
   *   association_id?, range_supervisor?, arriving_at? } }; a status is set
   *   only for a shift an association holds, never over 'present'
   * @return {Promise<object[]>} Per day: { date, scheduleId, from, to, changed,
   *   assigned }: the shift's association before and after, whether anything
   *   was written, and whether `to` was (re)assigned the shift
   */
  writeDays: async function writeDays({ dates, changes }) {
    return knex.transaction(async trx => {
      const range = await trx('range').orderBy('id').first('id');
      const days = [];
      for (const date of dates) {
        let day = await trx('range_reservation')
          .where({ range_id: range.id, date })
          .first('id', 'available');
        if (!day) {
          [day] = await trx('range_reservation')
            .insert({ range_id: range.id, date, available: false })
            .returning(['id', 'available']);
        }
        let schedule = await trx('scheduled_range_supervision')
          .where({ range_reservation_id: day.id })
          .first('id', 'open', 'close', 'association_id');
        if (!schedule) {
          [schedule] = await trx('scheduled_range_supervision')
            .insert({ range_reservation_id: day.id, open: '17:00', close: '20:00' })
            .returning(['id', 'open', 'close', 'association_id']);
        }
        let changed = false;

        if ('available' in changes && changes.available !== day.available) {
          await trx('range_reservation')
            .where({ id: day.id })
            .update({ available: changes.available });
          changed = true;
        }

        const scheduleChanges = {};
        for (const column of ['open', 'close', 'association_id']) {
          if (column in changes && changes[column] !== schedule[column]) {
            scheduleChanges[column] = changes[column];
          }
        }
        if (Object.keys(scheduleChanges).length > 0) {
          await trx('scheduled_range_supervision')
            .where({ id: schedule.id })
            .update(scheduleChanges);
          changed = true;
        }

        const from = schedule.association_id ?? null;
        const to = 'association_id' in changes ? changes.association_id : from;
        const key = { scheduled_range_supervision_id: schedule.id };
        const current = await trx('range_supervision').where(key).first('range_supervisor');
        let supervision;
        if (changes.range_supervisor) {
          // Set by an admin on the association's behalf (Pasi Autio,
          // 29.11.2026): only for a held shift, never over the tablet's present.
          if (to === null) {
            throw refusal(400, 'Only a shift held by an association has a status to set');
          }
          if (current?.range_supervisor === 'present') {
            throw refusal(409, 'The range officer is already present');
          }
          supervision = {
            range_supervisor: changes.range_supervisor,
            arriving_at: changes.range_supervisor === 'confirmed' ? (changes.arriving_at ?? null) : null,
            ...(to !== from ? { rangeofficer_id: null } : {})
          };
        } else {
          supervision = nextRangeSupervision(current, from, to);
        }
        if (supervision && current) {
          await trx('range_supervision')
            .where(key)
            .update({ ...supervision, updated_at: trx.fn.now() });
          changed = true;
        } else if (supervision) {
          await trx('range_supervision').insert({ ...key, ...supervision });
          changed = true;
        }

        const assigned = supervision?.range_supervisor === 'not confirmed';
        days.push({ date, scheduleId: schedule.id, from, to, changed, assigned });
      }
      return days;
    });
  }
};

module.exports = model;
