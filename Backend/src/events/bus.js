// One shared "message board" for the whole backend.
// Events: reminder_due, dose_updated, alert_created
//   - dose events carry the full Dose object
//   - alert_created carries the Alert object
const { EventEmitter } = require('events');

const bus = new EventEmitter();
bus.setMaxListeners(100); // each open browser tab adds 3 listeners

module.exports = bus;