require("dotenv").config();

const express = require("express");
const path = require("path");
const crypto = require("crypto");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const QRCode = require("qrcode");
const { authenticator } = require("otplib");

authenticator.options = { window: 1 };

const app = express();
const PORT = 3000;

// All money is stored as whole paise (100 paise = Rs 1). Never as decimals.
const STARTING_BALANCE_PAISE = 100000;
const MAX_TRANSFER_PAISE = 100000000;

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error("JWT_SECRET is missing. Add it to backend/.env");
  process.exit(1);
}

const TOTP_ENC_KEY_HEX = process.env.TOTP_ENC_KEY;
if (!TOTP_ENC_KEY_HEX || TOTP_ENC_KEY_HEX.length !== 64) {
  console.error("TOTP_ENC_KEY is missing or not 64 characters. Add it to backend/.env");
  process.exit(1);
}
const TOTP_ENC_KEY = Buffer.from(TOTP_ENC_KEY_HEX, "hex");

function encryptSecret(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", TOTP_ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map(function (b) { return b.toString("hex"); }).join(":");
}

function decryptSecret(stored) {
  const parts = stored.split(":");
  const decipher = crypto.createDecipheriv("aes-256-gcm", TOTP_ENC_KEY, Buffer.from(parts[0], "hex"));
  decipher.setAuthTag(Buffer.from(parts[1], "hex"));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(parts[2], "hex")), decipher.final()]);
  return decrypted.toString("utf8");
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

const userColumns = db.prepare("PRAGMA table_info(users)").all().map(function (c) { return c.name; });
if (!userColumns.includes("totp_secret_enc")) {
  db.exec("ALTER TABLE users ADD COLUMN totp_secret_enc TEXT");
}
if (!userColumns.includes("totp_enabled")) {
  db.exec("ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0");
}
if (!userColumns.includes("failed_attempts")) {
  db.exec("ALTER TABLE users ADD COLUMN failed_attempts INTEGER NOT NULL DEFAULT 0");
}
if (!userColumns.includes("locked_until")) {
  db.exec("ALTER TABLE users ADD COLUMN locked_until INTEGER NOT NULL DEFAULT 0");
}
if (!userColumns.includes("last_totp_step")) {
  db.exec("ALTER TABLE users ADD COLUMN last_totp_step INTEGER NOT NULL DEFAULT 0");
}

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

db.exec(`
  CREATE TABLE IF NOT EXISTS backup_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    code_hash TEXT NOT NULL,
    used_at INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )
`);

const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;

function isLocked(user) {
  return user.locked_until > Date.now();
}

function recordFailure(userId) {
  const row = db.prepare("SELECT failed_attempts FROM users WHERE id = ?").get(userId);
  const attempts = row.failed_attempts + 1;

  if (attempts >= MAX_ATTEMPTS) {
    db.prepare("UPDATE users SET failed_attempts = 0, locked_until = ? WHERE id = ?")
      .run(Date.now() + LOCK_MS, userId);
  } else {
    db.prepare("UPDATE users SET failed_attempts = ? WHERE id = ?").run(attempts, userId);
  }
}

function clearFailures(userId) {
  db.prepare("UPDATE users SET failed_attempts = 0, locked_until = 0 WHERE id = ?").run(userId);
}

function verifyTotpOnce(user, code) {
  const secret = decryptSecret(user.totp_secret_enc);
  const delta = authenticator.checkDelta(code, secret);

  if (delta === null || delta === undefined) {
    return false;
  }

  const step = Math.floor(Date.now() / 30000) + delta;

  if (step <= user.last_totp_step) {
    return false;
  }

  db.prepare("UPDATE users SET last_totp_step = ? WHERE id = ?").run(step, user.id);
  return true;
}

function hashBackupCode(code) {
  const clean = code.toLowerCase().replace(/-/g, "");
  return crypto.createHmac("sha256", TOTP_ENC_KEY).update(clean).digest("hex");
}

function makeBackupCodes(userId) {
  const codes = [];
  const insert = db.prepare("INSERT INTO backup_codes (user_id, code_hash) VALUES (?, ?)");

  const run = db.transaction(function () {
    db.prepare("DELETE FROM backup_codes WHERE user_id = ?").run(userId);
    for (let i = 0; i < 10; i++) {
      const raw = crypto.randomBytes(5).toString("hex");
      const code = raw.slice(0, 5) + "-" + raw.slice(5);
      codes.push(code);
      insert.run(userId, hashBackupCode(code));
    }
  });

  run();
  return codes;
}

function useBackupCode(userId, code) {
  const result = db
    .prepare("UPDATE backup_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL")
    .run(Date.now(), userId, hashBackupCode(code));
  return result.changes === 1;
}

app.use(express.json());
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "..", "frontend")));

function requireAuth(req, res, next) {
  const token = req.cookies.token;

  if (!token) {
    return res.status(401).json({ error: "Login required." });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.purpose) {
      return res.status(401).json({ error: "Invalid or expired token." });
    }
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired token." });
  }
}

function setSessionCookie(res, user) {
  const token = jwt.sign(
    { id: user.id, username: user.username },
    JWT_SECRET,
    { expiresIn: "1h" }
  );

  res.cookie("token", token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 1000
  });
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
    .prepare("SELECT id, username, password_hash, totp_enabled, locked_until FROM users WHERE username = ?")
    .get(username);

  const hashToCheck = user ? user.password_hash : DUMMY_HASH;
  const passwordMatches = bcrypt.compareSync(password, hashToCheck);

  if (user && isLocked(user)) {
    return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  }

  if (!user || !passwordMatches) {
    if (user) {
      recordFailure(user.id);
    }
    return res.status(401).json({ error: "Invalid username or password." });
  }

  if (user.totp_enabled === 1) {
    const pending = jwt.sign({ id: user.id, purpose: "2fa" }, JWT_SECRET, { expiresIn: "5m" });

    res.cookie("pending", pending, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      maxAge: 5 * 60 * 1000
    });

    return res.json({ twofa_required: true });
  }

  clearFailures(user.id);
  setSessionCookie(res, user);
  res.json({ username: user.username });
});

app.post("/api/login/2fa", function (req, res) {
  const code = req.body.code;
  const pendingToken = req.cookies.pending;

  if (!pendingToken) {
    return res.status(401).json({ error: "Login session expired. Please log in again." });
  }

  let payload;
  try {
    payload = jwt.verify(pendingToken, JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: "Login session expired. Please log in again." });
  }

  if (payload.purpose !== "2fa") {
    return res.status(401).json({ error: "Login session expired. Please log in again." });
  }

  const isTotp = typeof code === "string" && /^\d{6}$/.test(code);
  const isBackup = typeof code === "string" && /^[0-9a-f]{5}-?[0-9a-f]{5}$/i.test(code);

  if (!isTotp && !isBackup) {
    return res.status(400).json({ error: "Enter the 6-digit code or a backup code." });
  }

  const user = db
    .prepare("SELECT id, username, totp_secret_enc, totp_enabled, locked_until, last_totp_step FROM users WHERE id = ?")
    .get(payload.id);

  if (!user || user.totp_enabled !== 1 || !user.totp_secret_enc) {
    return res.status(401).json({ error: "Login session expired. Please log in again." });
  }

  if (isLocked(user)) {
    return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  }

  const codeOk = isTotp ? verifyTotpOnce(user, code) : useBackupCode(user.id, code);

  if (!codeOk) {
    recordFailure(user.id);
    return res.status(401).json({ error: "Incorrect code." });
  }

  clearFailures(user.id);
  res.clearCookie("pending");
  setSessionCookie(res, user);
  res.json({ username: user.username });
});

app.post("/api/logout", function (req, res) {
  res.clearCookie("token");
  res.clearCookie("pending");
  res.json({ ok: true });
});

app.get("/api/me", requireAuth, function (req, res) {
  const user = db
    .prepare("SELECT id, username, balance_paise, totp_enabled FROM users WHERE id = ?")
    .get(req.user.id);

  if (!user) {
    return res.status(401).json({ error: "Account not found." });
  }

  const left = db
    .prepare("SELECT COUNT(*) AS n FROM backup_codes WHERE user_id = ? AND used_at IS NULL")
    .get(user.id).n;

  res.json({
    id: user.id,
    username: user.username,
    balance_paise: user.balance_paise,
    twofa_enabled: user.totp_enabled === 1,
    backup_codes_left: left
  });
});

app.post("/api/2fa/setup", requireAuth, async function (req, res, next) {
  try {
    const user = db
      .prepare("SELECT id, username, totp_enabled FROM users WHERE id = ?")
      .get(req.user.id);

    if (!user) {
      return res.status(401).json({ error: "Account not found." });
    }

    if (user.totp_enabled === 1) {
      return res.status(400).json({ error: "2-step verification is already on." });
    }

    const secret = authenticator.generateSecret();
    db.prepare("UPDATE users SET totp_secret_enc = ? WHERE id = ?")
      .run(encryptSecret(secret), user.id);

    const uri = authenticator.keyuri(user.username, "SecurePay", secret);
    const qr = await QRCode.toDataURL(uri);

    res.json({ qr: qr, secret: secret });
  } catch (err) {
    next(err);
  }
});

app.post("/api/2fa/enable", requireAuth, function (req, res) {
  const code = req.body.code;

  if (typeof code !== "string" || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: "Enter the 6-digit code from your app." });
  }

  const user = db
    .prepare("SELECT id, totp_secret_enc, totp_enabled FROM users WHERE id = ?")
    .get(req.user.id);

  if (!user || !user.totp_secret_enc) {
    return res.status(400).json({ error: "Start the setup first." });
  }

  if (user.totp_enabled === 1) {
    return res.status(400).json({ error: "2-step verification is already on." });
  }

  const secret = decryptSecret(user.totp_secret_enc);

  if (!authenticator.check(code, secret)) {
    return res.status(400).json({ error: "Incorrect code. Try the newest code." });
  }

  db.prepare("UPDATE users SET totp_enabled = 1 WHERE id = ?").run(user.id);
  const backupCodes = makeBackupCodes(user.id);
  res.json({ enabled: true, backup_codes: backupCodes });
});

app.post("/api/2fa/disable", requireAuth, function (req, res) {
  const password = req.body.password;
  const code = req.body.code;

  if (typeof password !== "string" || typeof code !== "string" || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: "Enter your password and the 6-digit code." });
  }

  const user = db
    .prepare("SELECT id, password_hash, totp_secret_enc, totp_enabled, locked_until, last_totp_step FROM users WHERE id = ?")
    .get(req.user.id);

  if (!user || user.totp_enabled !== 1 || !user.totp_secret_enc) {
    return res.status(400).json({ error: "2-step verification is not on." });
  }

  if (isLocked(user)) {
    return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes." });
  }

  if (!bcrypt.compareSync(password, user.password_hash)) {
    recordFailure(user.id);
    return res.status(400).json({ error: "Incorrect password or code." });
  }

  if (!verifyTotpOnce(user, code)) {
    recordFailure(user.id);
    return res.status(400).json({ error: "Incorrect password or code." });
  }

  clearFailures(user.id);
  db.prepare("UPDATE users SET totp_enabled = 0, totp_secret_enc = NULL WHERE id = ?").run(user.id);
  db.prepare("DELETE FROM backup_codes WHERE user_id = ?").run(user.id);
  res.json({ enabled: false });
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
