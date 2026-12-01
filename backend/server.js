const express = require("express");
const path = require("path");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");

const app = express();
const PORT = 3000;

const db = new Database(path.join(__dirname, "securepay.db"));

db.exec(`
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    type TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`);

app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "frontend")));

app.get("/api/transactions", function (req, res) {
  const rows = db
    .prepare("SELECT id, description, amount, type FROM transactions ORDER BY id")
    .all();
  res.json(rows);
});

app.post("/api/transactions", function (req, res) {
  const description = req.body.description;
  const amount = req.body.amount;
  const type = req.body.type;

  if (typeof description !== "string" || description.trim() === "") {
    return res.status(400).json({ error: "Description is required." });
  }

  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: "Amount must be a number greater than 0." });
  }

  if (type !== "income" && type !== "expense") {
    return res.status(400).json({ error: "Type must be income or expense." });
  }

  const result = db
    .prepare("INSERT INTO transactions (description, amount, type) VALUES (?, ?, ?)")
    .run(description.trim(), amount, type);

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    description: description.trim(),
    amount: amount,
    type: type
  });
});

app.post("/api/register", function (req, res) {
  const username = req.body.username;
  const password = req.body.password;

  if (typeof username !== "string" || !/^[a-zA-Z0-9_]{3,30}$/.test(username)) {
    return res.status(400).json({ error: "Username must be 3-30 letters, numbers or underscores." });
  }

  if (typeof password !== "string" || password.length < 8 || password.length > 72) {
    return res.status(400).json({ error: "Password must be 8-72 characters." });
  }

  const existing = db.prepare("SELECT id FROM users WHERE username = ?").get(username);
  if (existing) {
    return res.status(409).json({ error: "Username already taken." });
  }

  const passwordHash = bcrypt.hashSync(password, 10);

  const result = db
    .prepare("INSERT INTO users (username, password_hash) VALUES (?, ?)")
    .run(username, passwordHash);

  res.status(201).json({ id: Number(result.lastInsertRowid), username: username });
});

app.listen(PORT, function () {
  console.log("Server running on port " + PORT);
});
