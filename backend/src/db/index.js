const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const config = require("../config");

const isMemory = process.env.DB_IN_MEMORY === "true";
if (!isMemory) fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });

const db = new Database(isMemory ? ":memory:" : path.join(config.dataDir, "sharathi.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
require("./migrate")(db);

module.exports = db;
