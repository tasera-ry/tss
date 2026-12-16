const path = require('path');
const root = path.join(__dirname, '..');
const services = require(path.join(root, 'services'));
const { sendPending, verifyEmailCredentials, scheduleEmailReminder } = require('../mailer.js');

const controller = {
  read: async function readSettings(request, response) {
    const settings = await services.emailSettings.read();
    return response.status(200).send(settings);
  },
  update: async function updateSettings(request, response) {
    // callback for verifyEmailCredentials
    const updateEmailSettings = async (error, success) => {
      if (error) {
        console.error("updateEmailSettings error:", error)
        return response.status(500).send({success: false, ...error})
      } else if (success) { 
        await services.emailSettings.update(request.body);
        scheduleEmailReminder(request.body);
        return response.status(200).send();
      }
    }
    verifyEmailCredentials(request.body, updateEmailSettings);
  },
  sendPendingEmails: async function sendPendingEmails(request, response) {
    const result = await sendPending();
    if (!result) {
      return response.status(500).send({ success: false, error: 'Failed to send pending emails.' });
    }
    if (result.message === 'No messages to send.') {
      return response.status(404).send({ success: false, error: result.message });
    }
    if (!result.success) {
      const errMsg = result.error || (result.errors && result.errors.map(e => e.error).join(', ')) || 'Failed to send pending emails.';
      console.error('sendPendingEmails error:', result.error || result.errors);
      return response.status(500).send({
        success: false,
        sentCount: result.sentCount || 0,
        failedCount: result.failedCount || 0,
        error: errMsg,
      });
    }
    return response.status(200).send({
      success: true,
      sentCount: result.sentCount || 0,
      failedCount: 0,
    });
  }
};

module.exports = controller;