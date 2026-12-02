require("dotenv").config();

const express = require("express");
const path = require("path");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const app = express();
const PORT = 3000;
const STARTING_BALANCE_CENTS = 100000;

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error("JWT_SECRET is missing. Add it to backend/.env");
  process.exit(1);
}

const DUMMY_HASH = bcrypt.hashSync("dummy-password", 10);

const db = new Database(path.join(__dirname, "securepay.db"));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    balance_cents INTEGER NOT NULL DEFAULT 100000,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    type TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`);

app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "frontend")));

function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const parts = header.split(" ");

  if (parts[0] !== "Bearer" || !parts[1]) {
    return res.status(401).json({ error: "Login required." });
  }

  try {
    req.user = jwt.verify(parts[1], JWT_SECRET);
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token." });
  }
}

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
    .prepare("INSERT INTO users (username, password_hash, balance_cents) VALUES (?, ?, ?)")
    .run(username, passwordHash, STARTING_BALANCE_CENTS);

  res.status(201).json({ id: Number(result.lastInsertRowid), username: username });
});

app.post("/api/login", function (req, res) {
  const username = req.body.username;
  const password = req.body.password;

  if (typeof username !== "string" || typeof password !== "string") {
    return res.status(400).json({ error: "Username and password are required." });
  }

  const user = db
    .prepare("SELECT id, username, password_hash FROM users WHERE username = ?")
    .get(username);

  const hashToCheck = user ? user.password_hash : DUMMY_HASH;
  const passwordMatches = bcrypt.compareSync(password, hashToCheck);

  if (!user || !passwordMatches) {
    return res.status(401).json({ error: "Invalid username or password." });
  }

  const token = jwt.sign(
    { id: user.id, username: user.username },
    JWT_SECRET,
    { expiresIn: "1h" }
  );

  res.json({ token: token });
});

app.get("/api/me", requireAuth, function (req, res) {
  const user = db
    .prepare("SELECT id, username, balance_cents FROM users WHERE id = ?")
    .get(req.user.id);

  if (!user) {
    return res.status(401).json({ error: "Account not found." });
  }

  res.json(user);
});

app.get("/api/transactions", requireAuth, function (req, res) {
  const rows = db
    .prepare("SELECT id, description, amount, type FROM transactions WHERE user_id = ? ORDER BY id")
    .all(req.user.id);
  res.json(rows);
});

app.post("/api/transactions", requireAuth, function (req, res) {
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
    .prepare("INSERT INTO transactions (user_id, description, amount, type) VALUES (?, ?, ?, ?)")
    .run(req.user.id, description.trim(), amount, type);

  res.status(201).json({
    id: Number(result.lastInsertRowid),
    description: description.trim(),
    amount: amount,
    type: type
  });
});

app.listen(PORT, function () {
  console.log("Server running on port " + PORT);
});
