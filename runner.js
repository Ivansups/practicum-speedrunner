// Project and quiz helpers supply timeouts in seconds.
const { runInMain } = require('./lib/platform/macos');
module.exports.runInMain = (code, seconds = 6) => runInMain(code, seconds * 1000);
