const express = require("express");
const path = require("path");
const app = express();
const PORT = 3000;
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "frontend")));
const transactions = [];

app.get("/api/transactions", function (req, res) {
  res.json(transactions);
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

  const transaction = {
    id: transactions.length + 1,
    description: description.trim(),
    amount: amount,
    type: type
  };
  transactions.push(transaction);
  res.status(201).json(transaction);
});

app.listen(PORT, function () {
  console.log("Server running on port " + PORT);
});
 