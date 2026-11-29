/**
 * Twilio notifier: FULLY COMMENTED OUT ON PURPOSE.
 *
 * NO REAL MESSAGE IS EVER SENT IN THE PROTOTYPE. Everything below is a
 * reference for a future version. Do not uncomment it for the demo.
 *
 * Environment variables it would need:
 *   TWILIO_ACCOUNT_SID   your Twilio account SID
 *   TWILIO_AUTH_TOKEN    your Twilio auth token
 *   TWILIO_FROM          the Twilio sender number (SMS), e.g. +1415XXXXXXX
 *   FAMILY_WHATSAPP_TO   the family's WhatsApp number, e.g. +91XXXXXXXXXX
 *
 * // const twilio = require('twilio'); // npm install twilio (not installed now)
 * //
 * // function createTwilioNotifier() {
 * //   const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
 * //
 * //   return {
 * //     async send(alert, contact) {
 * //       // --- SMS ---
 * //       await client.messages.create({
 * //         from: process.env.TWILIO_FROM,
 * //         to: contact.phone,
 * //         body: alert.text,
 * //       });
 * //
 * //       // --- WhatsApp (Twilio sandbox or approved sender) ---
 * //       await client.messages.create({
 * //         from: 'whatsapp:' + process.env.TWILIO_FROM,
 * //         to: 'whatsapp:' + process.env.FAMILY_WHATSAPP_TO,
 * //         body: alert.text,
 * //       });
 * //     },
 * //   };
 * // }
 * //
 * // module.exports = { createTwilioNotifier };
 */
'use strict';

module.exports = {}; // intentionally empty: nothing is active in the prototype