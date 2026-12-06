const DEFAULT_MESSAGE = 'Hei, teille annettuja päävalvojavuoroja on peruttu. Terveisin Tampereen Seudun Ampumaratayhdistys ry.';
const NEW_COLLAGE_MESSAGE = '{assigned} - Annettujen vuorojen määrä\n{update} - Muutettujen vuorojen määrä\n{cancelled} - Peruttujen vuorojen määrä';
const OLD_COLLAGE_MESSAGE = '{assigned} - Annettujen vuorojen määrä\n{update} - Muutettujen vuorojen määrä';

exports.up = async function (knex) {
  const existing = await knex('settings').where({ setting_name: 'email_cancelled_msg' }).first();
  if (!existing) {
    await knex('settings').insert({
      setting_name: 'email_cancelled_msg',
      setting_value: { cancelledMsg: DEFAULT_MESSAGE },
    });
  }

  await knex('settings')
    .where({ setting_name: 'email_collage_msg' })
    .update({
      setting_value: { collageMsg: NEW_COLLAGE_MESSAGE },
    });
};

exports.down = async function (knex) {
  await knex('settings').where({ setting_name: 'email_cancelled_msg' }).del();

  await knex('settings')
    .where({ setting_name: 'email_collage_msg' })
    .update({
      setting_value: { collageMsg: OLD_COLLAGE_MESSAGE },
    });
};