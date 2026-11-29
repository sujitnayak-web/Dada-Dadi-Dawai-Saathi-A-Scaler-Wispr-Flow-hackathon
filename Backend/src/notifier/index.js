/**
 * Notifier: how family alerts leave the system.
 *
 * Interface:   send(alert, contact)   where contact = { name, phone }
 *
 * The prototype ONLY prints to the console. No real SMS or WhatsApp is ever sent.
 */
'use strict';

const logger = require('../logger');

const ConsoleNotifier = {
  /** Pretend to notify the family by logging the message. */
  send(alert, contact) {
    const name = (contact && contact.name) || 'Family';
    const phone = (contact && contact.phone) || 'no phone';
    logger.info(`[NOTIFY] -> ${name} (${phone}): ${alert.text}`);
  },
};

/** Returns the notifier to use. Always the console one in this prototype. */
function getNotifier() {
  // To experiment with Twilio later (see twilio.stub.js), uncomment:
  // if (process.env.NOTIFIER === 'twilio') return require('./twilio.stub').createTwilioNotifier();
  return ConsoleNotifier;
}

module.exports = { getNotifier, ConsoleNotifier };