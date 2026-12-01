const form = document.getElementById("transaction-form");
const list = document.getElementById("transaction-list");
const totalEl = document.getElementById("total");
const errorEl = document.getElementById("error");

let transactions = [];

function render() {
  list.innerHTML = "";
  let total = 0;

  transactions.forEach(function (t) {
    const item = document.createElement("li");
    item.textContent = t.description + " : $" + t.amount + " (" + t.type + ")";
    list.appendChild(item);

    if (t.type === "income") {
      total += t.amount;
    } else {
      total -= t.amount;
    }
  });

  totalEl.textContent = total;
}

async function loadTransactions() {
  const response = await fetch("/api/transactions");
  transactions = await response.json();
  render();
}

form.addEventListener("submit", async function (event) {
  event.preventDefault();

  const description = document.getElementById("description").value;
  const amount = Number(document.getElementById("amount").value);
  const type = document.getElementById("type").value;

  if (description.trim() === "") {
    errorEl.textContent = "Description is required.";
    return;
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    errorEl.textContent = "Amount must be a number greater than 0.";
    return;
  }

  const response = await fetch("/api/transactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ description: description, amount: amount, type: type })
  });

  const data = await response.json();

  if (!response.ok) {
    errorEl.textContent = data.error;
    return;
  }

  errorEl.textContent = "";
  await loadTransactions();
  form.reset();
});

document.getElementById("amount").addEventListener("input", function () {
  errorEl.textContent = "";
});

loadTransactions();
