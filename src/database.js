import Database from 'better-sqlite3';

const db = new Database('kaloria.db');

// Initialize tables
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    telegram_id INTEGER PRIMARY KEY,
    age INTEGER,
    weight REAL,
    height REAL,
    sex TEXT,
    activity_level TEXT,
    goal TEXT,
    bmr REAL,
    tdee REAL
  );

  CREATE TABLE IF NOT EXISTS meals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    raw_text TEXT,
    calories_estimated REAL DEFAULT 0,
    ai_response_json TEXT,
    notes TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users (telegram_id)
  );
`);

// Ensure columns exist for existing databases
try {
  db.exec("ALTER TABLE users ADD COLUMN goal TEXT;");
} catch (e) {}
try {
  db.exec("ALTER TABLE meals ADD COLUMN notes TEXT;");
} catch (e) {}
try {
  db.exec("ALTER TABLE meals ADD COLUMN ai_response_json TEXT;");
} catch (e) {}

export const saveUser = (user) => {
  const stmt = db.prepare(`
    INSERT INTO users (telegram_id, age, weight, height, sex, activity_level, goal, bmr, tdee)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(telegram_id) DO UPDATE SET
      age = excluded.age,
      weight = excluded.weight,
      height = excluded.height,
      sex = excluded.sex,
      activity_level = excluded.activity_level,
      goal = excluded.goal,
      bmr = excluded.bmr,
      tdee = excluded.tdee
  `);
  stmt.run(
    user.telegram_id,
    user.age,
    user.weight,
    user.height,
    user.sex,
    user.activity_level,
    user.goal,
    user.bmr,
    user.tdee
  );
};

export const getUser = (telegram_id) => {
  const stmt = db.prepare('SELECT * FROM users WHERE telegram_id = ?');
  return stmt.get(telegram_id);
};

export const addMeal = (user_id, raw_text, calories_estimated = 0, notes = null, ai_response_json = null) => {
  const stmt = db.prepare(`
    INSERT INTO meals (user_id, raw_text, calories_estimated, notes, ai_response_json)
    VALUES (?, ?, ?, ?, ?)
  `);
  return stmt.run(user_id, raw_text, calories_estimated, notes, ai_response_json);
};

export const getTodayMeals = (user_id) => {
  // SQLite date('now') returns YYYY-MM-DD
  const stmt = db.prepare(`
    SELECT * FROM meals 
    WHERE user_id = ? AND date(timestamp, 'localtime') = date('now', 'localtime')
    ORDER BY timestamp ASC
  `);
  return stmt.all(user_id);
};

export const clearTodayMeals = (user_id) => {
  const stmt = db.prepare(`
    DELETE FROM meals 
    WHERE user_id = ? AND date(timestamp, 'localtime') = date('now', 'localtime')
  `);
  return stmt.run(user_id);
};

export default db;
