const db = require("../db");

const get = db.prepare("SELECT value FROM settings WHERE key = ?");
const set = db.prepare(
  "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
);

module.exports = {
  get: (key, fallback = null) => get.get(key)?.value ?? fallback,
  set: (key, value) => set.run(key, value),
};
