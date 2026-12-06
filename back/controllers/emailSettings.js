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
    if (!Array.isArray(result)) {
      if (result.message === 'No messages to send.') {
        return response.status(404).send({ success: false, error: result.message });
      }
      const errMsg = result.error || (result.errors && result.errors.map(e => e.error).join(', ')) || 'Failed to send pending emails.';
      console.error('sendPendingEmails error:', result.error || result.errors);
      return response.status(500).send({ success: false, error: errMsg });
    }
    const failed = result.filter(r => !r.success);
    if (failed.length > 0) {
      console.error('sendPendingEmails error:', failed);
      return response.status(500).send({ success: false, error: failed.map(f => f.error).join(', ') });
    }
    return response.status(200).send({ success: true });
  }
};

module.exports = controller;