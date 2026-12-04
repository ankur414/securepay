const usernameEl = document.getElementById("username");
const balanceEl = document.getElementById("balance");
const logoutBtn = document.getElementById("logout-btn");
const sendForm = document.getElementById("send-form");
const toInput = document.getElementById("to");
const amountInput = document.getElementById("amount");
const reviewBtn = document.getElementById("review-btn");
const confirmBox = document.getElementById("confirm-box");
const confirmText = document.getElementById("confirm-text");
const confirmBtn = document.getElementById("confirm-btn");
const cancelBtn = document.getElementById("cancel-btn");
const messageEl = document.getElementById("message");
const historyEl = document.getElementById("history");
const emptyEl = document.getElementById("empty");

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dateFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata"
});

let myUsername = "";
let pending = null;

function formatPaise(paise) {
  return rupees.format(paise / 100);
}

function showMessage(text, isError) {
  messageEl.textContent = text;
  messageEl.className = isError ? "message" : "message success";

  if (isError && text !== "") {
    sendForm.reset();
  }
}

async function loadAccount() {
  const response = await fetch("/api/me");

  if (response.status === 401) {
    window.location.href = "index.html";
    return;
  }

  const me = await response.json();
  myUsername = me.username;
  usernameEl.textContent = me.username;
  balanceEl.textContent = formatPaise(me.balance_paise);
}

async function loadHistory() {
  const response = await fetch("/api/transfers");

  if (response.status === 401) {
    window.location.href = "index.html";
    return;
  }

  const rows = await response.json();
  historyEl.innerHTML = "";
  emptyEl.classList.toggle("hidden", rows.length > 0);

  rows.forEach(function (row) {
    const sentByMe = row.sender === myUsername;

    const item = document.createElement("li");

    const left = document.createElement("div");
    const who = document.createElement("div");
    who.textContent = sentByMe ? "Sent to " + row.recipient : "Received from " + row.sender;
    const when = document.createElement("div");
    when.className = "muted small";
    when.textContent = dateFormat.format(new Date(row.created_at.replace(" ", "T") + "Z"));
    left.appendChild(who);
    left.appendChild(when);

    const amount = document.createElement("div");
    amount.className = sentByMe ? "amount out" : "amount in";
    amount.textContent = (sentByMe ? "-" : "+") + formatPaise(row.amount_paise);

    item.appendChild(left);
    item.appendChild(amount);
    historyEl.appendChild(item);
  });
}

function lockForm(locked) {
  toInput.readOnly = locked;
  amountInput.readOnly = locked;
  reviewBtn.disabled = locked;
}

function cancelConfirm() {
  pending = null;
  confirmBox.classList.add("hidden");
  lockForm(false);
}

sendForm.addEventListener("submit", function (event) {
  event.preventDefault();
  showMessage("", true);

  const to = toInput.value.trim();
  const amountText = amountInput.value.trim();

  if (to === "") {
    showMessage("Please enter the recipient's username.", true);
    return;
  }

  if (!/^\d{1,9}(\.\d{1,2})?$/.test(amountText) || Number(amountText) <= 0) {
    showMessage("Enter a valid amount, like 25 or 25.50.", true);
    return;
  }

  pending = { to: to, amount: Number(amountText) };
  confirmText.textContent = "Send " + rupees.format(pending.amount) + " to " + pending.to + "?";
  confirmBox.classList.remove("hidden");
  lockForm(true);
});

cancelBtn.addEventListener("click", cancelConfirm);

confirmBtn.addEventListener("click", async function () {
  if (!pending) {
    return;
  }

  confirmBtn.disabled = true;
  cancelBtn.disabled = true;

  try {
    const response = await fetch("/api/transfer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to: pending.to, amount: pending.amount })
    });

    if (response.status === 401) {
      window.location.href = "index.html";
      return;
    }

    let data = {};
    try {
      data = await response.json();
    } catch (err) {
      data = {};
    }

    if (!response.ok) {
      showMessage(data.error || "Transfer failed.", true);
      cancelConfirm();
      return;
    }

    showMessage("Sent " + formatPaise(data.amount_paise) + " to " + data.sent_to + ".", false);
    sendForm.reset();
    cancelConfirm();
    await loadAccount();
    await loadHistory();
  } catch (err) {
    showMessage("Network problem. Please try again.", true);
    cancelConfirm();
  } finally {
    confirmBtn.disabled = false;
    cancelBtn.disabled = false;
  }
});

logoutBtn.addEventListener("click", async function () {
  await fetch("/api/logout", { method: "POST" });
  window.location.href = "index.html";
});

async function start() {
  await loadAccount();
  await loadHistory();
}

start();
