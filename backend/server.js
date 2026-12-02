require("dotenv").config();

const express = require("express");
const path = require("path");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");

const app = express();
const PORT = 3000;

// All money is stored as whole paise (100 paise = Rs 1). Never as decimals.
const STARTING_BALANCE_PAISE = 100000; // Rs 1,000.00 of mock money
const MAX_TRANSFER_PAISE = 100000000; // Rs 10,00,000.00 per transfer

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
    balance_paise INTEGER NOT NULL DEFAULT 100000,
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

db.exec(`
  CREATE TABLE IF NOT EXISTS transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    recipient_id INTEGER NOT NULL,
    amount_paise INTEGER NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (sender_id) REFERENCES users(id),
    FOREIGN KEY (recipient_id) REFERENCES users(id)
  )
`);

app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "..", "frontend")));

function requireAuth(req, res, next) {
  const token = req.cookies.token;

  if(!token){
    return res.status(401).json({ error: "Login Required." });
  }
  try{
    req.user = jwt.verify(token,JWT_SECRET);
    next();
  }
  catch (err){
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
    .prepare("INSERT INTO users (username, password_hash, balance_paise) VALUES (?, ?, ?)")
    .run(username, passwordHash, STARTING_BALANCE_PAISE);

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

  res.cookie("token", token, {
    httpOnly:true,
    sameSite:"strict",
    secure: process.env.NODE_ENV==="production",
    maxAge: 60*60*1000
  });
  res.json({ username: user.username });
});

app.get("/api/me", requireAuth, function (req, res) {
  const user = db
    .prepare("SELECT id, username, balance_paise FROM users WHERE id = ?")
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

const runTransfer = db.transaction(function (senderId, recipientId, paise) {
  const debit = db
    .prepare("UPDATE users SET balance_paise = balance_paise - ? WHERE id = ? AND balance_paise >= ?")
    .run(paise, senderId, paise);

  if (debit.changes === 0) {
    return false;
  }

  db.prepare("UPDATE users SET balance_paise = balance_paise + ? WHERE id = ?")
    .run(paise, recipientId);

  db.prepare("INSERT INTO transfers (sender_id, recipient_id, amount_paise) VALUES (?, ?, ?)")
    .run(senderId, recipientId, paise);

  return true;
});

// The request sends rupees (for example 25.50). The server converts to paise.
app.post("/api/transfer", requireAuth, function (req, res) {
  const to = req.body.to;
  const amount = req.body.amount;

  if (typeof to !== "string" || to.trim() === "") {
    return res.status(400).json({ error: "Recipient username is required." });
  }

  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: "Amount must be a number greater than 0." });
  }

  const paise = Math.round(amount * 100);

  if (Math.abs(amount * 100 - paise) > 0.000001) {
    return res.status(400).json({ error: "Amount can have at most 2 decimal places." });
  }

  if (paise < 1 || paise > MAX_TRANSFER_PAISE) {
    return res.status(400).json({ error: "Amount is out of range." });
  }

  const recipient = db
    .prepare("SELECT id, username FROM users WHERE username = ?")
    .get(to.trim());

  if (!recipient) {
    return res.status(404).json({ error: "Recipient not found." });
  }

  if (recipient.id === req.user.id) {
    return res.status(400).json({ error: "You cannot send money to yourself." });
  }

  const ok = runTransfer(req.user.id, recipient.id, paise);

  if (!ok) {
    return res.status(400).json({ error: "Insufficient balance." });
  }

  const me = db.prepare("SELECT balance_paise FROM users WHERE id = ?").get(req.user.id);

  res.status(201).json({
    sent_to: recipient.username,
    amount_paise: paise,
    new_balance_paise: me.balance_paise
  });
});

app.get("/api/transfers", requireAuth, function (req, res) {
  const rows = db
    .prepare(`
      SELECT t.id, t.amount_paise, t.created_at,
             s.username AS sender, r.username AS recipient
      FROM transfers t
      JOIN users s ON s.id = t.sender_id
      JOIN users r ON r.id = t.recipient_id
      WHERE t.sender_id = ? OR t.recipient_id = ?
      ORDER BY t.id DESC
    `)
    .all(req.user.id, req.user.id);

  res.json(rows);
});

app.post("/api/logut", function(req,res){
  res.clearCookie("token");
  res.json({ ok: true });
});

app.use(function (err, req, res, next) {
  console.error("Error:", err.message);
  const status = err.status && err.status < 500 ? err.status : 500;
  res.status(status).json({
    error: status === 500 ? "Something went wrong." : "Invalid request."
  });
});

app.listen(PORT, function () {
  console.log("Server running on port " + PORT);
});
