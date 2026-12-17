const config = require("../config");

// Structured one-line JSON in production, readable text in development.
// Never pass tokens or message bodies in `fields`.
function write(level, scope, message, fields) {
  const stream = level === "error" ? console.error : console.log;
  if (config.isProduction) {
    stream(JSON.stringify({ time: new Date().toISOString(), level, scope, message, ...fields }));
  } else {
    stream(`[${scope}] ${message}`, fields && Object.keys(fields).length ? fields : "");
  }
}

module.exports = (scope) => ({
  info: (message, fields) => write("info", scope, message, fields),
  warn: (message, fields) => write("warn", scope, message, fields),
  error: (message, fields) => write("error", scope, message, fields),
});
