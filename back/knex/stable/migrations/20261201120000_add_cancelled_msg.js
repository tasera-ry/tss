const DEFAULT_MESSAGE = 'Hei, teille annettuja päävalvojavuoroja on peruttu. Terveisin Tampereen Seudun Ampumaratayhdistys ry.';
const COLLAGE_CANCELLED_LINE = '{cancelled} - Peruttujen vuorojen määrä';

exports.up = async function (knex) {
  const existing = await knex('settings').where({ setting_name: 'email_cancelled_msg' }).first();
  if (!existing) {
    await knex('settings').insert({
      setting_name: 'email_cancelled_msg',
      setting_value: { cancelledMsg: DEFAULT_MESSAGE },
    });
  }

  const collageRow = await knex('settings').where({ setting_name: 'email_collage_msg' }).first();
  const currentCollage = collageRow && collageRow.setting_value && collageRow.setting_value.collageMsg;
  if (typeof currentCollage === 'string' && !currentCollage.includes('{cancelled}')) {
    await knex('settings')
      .where({ setting_name: 'email_collage_msg' })
      .update({
        setting_value: {
          ...collageRow.setting_value,
          collageMsg: `${currentCollage.trimEnd()}\n${COLLAGE_CANCELLED_LINE}`,
        },
      });
  }
};

exports.down = async function (knex) {
  await knex('settings').where({ setting_name: 'email_cancelled_msg' }).del();

  const collageRow = await knex('settings').where({ setting_name: 'email_collage_msg' }).first();
  const currentCollage = collageRow && collageRow.setting_value && collageRow.setting_value.collageMsg;
  const suffix = `\n${COLLAGE_CANCELLED_LINE}`;
  if (typeof currentCollage === 'string' && currentCollage.endsWith(suffix)) {
    await knex('settings')
      .where({ setting_name: 'email_collage_msg' })
      .update({
        setting_value: {
          ...collageRow.setting_value,
          collageMsg: currentCollage.slice(0, -suffix.length),
        },
      });
  }
};