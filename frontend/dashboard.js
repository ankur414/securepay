const usernameEl = document.getElementById("username");
const balanceEl = document.getElementById("balance");
const logoutBtn = document.getElementById("logout-btn");

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

async function loadAccount() {
  const response = await fetch("/api/me");

  if (response.status === 401) {
    window.location.href = "index.html";
    return;
  }

  const me = await response.json();
  usernameEl.textContent = me.username;
  balanceEl.textContent = rupees.format(me.balance_paise / 100);
}

logoutBtn.addEventListener("click", async function () {
  await fetch("/api/logout", { method: "POST" });
  window.location.href = "index.html";
});

loadAccount();
