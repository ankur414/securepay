const express = require("express");
const path = require("path");
const Database = require("better-sqlite3");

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

app.listen(PORT, function () {
  console.log("Server running on port " + PORT);
});
