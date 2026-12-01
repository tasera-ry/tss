const DEFAULT_MESSAGE = 'Hei, teille annettuja päävalvojavuoroja on peruttu. Terveisin Tampereen Seudun Ampumaratayhdistys ry.';

exports.up = async function (knex) {
  const existing = await knex('settings').where({ setting_name: 'email_cancelled_msg' }).first();
  if (!existing) {
    await knex('settings').insert({
      setting_name: 'email_cancelled_msg',
      setting_value: { cancelledMsg: DEFAULT_MESSAGE },
    });
  }
};

exports.down = function (knex) {
  return knex('settings').where({ setting_name: 'email_cancelled_msg' }).del();
};