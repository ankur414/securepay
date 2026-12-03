const statusEl = document.getElementById("status");
const startBtn = document.getElementById("start-btn");
const setupBox = document.getElementById("setup-box");
const qrEl = document.getElementById("qr");
const secretEl = document.getElementById("secret");
const enableForm = document.getElementById("enable-form");
const codeInput = document.getElementById("code");
const enableBtn = document.getElementById("enable-btn");
const messageEl = document.getElementById("message");

function showMessage(text, isError) {
  messageEl.textContent = text;
  messageEl.className = isError ? "message" : "message success";
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {})
  });

  let data = {};
  try {
    data = await response.json();
  } catch (err) {
    data = {};
  }

  return { ok: response.ok, status: response.status, data: data };
}

async function loadStatus() {
  const response = await fetch("/api/me");

  if (response.status === 401) {
    window.location.href = "index.html";
    return;
  }

  const me = await response.json();

  if (me.twofa_enabled) {
    statusEl.textContent = "2-step verification is ON.";
    startBtn.classList.add("hidden");
    setupBox.classList.add("hidden");
  } else {
    statusEl.textContent = "2-step verification is OFF. Turn it on to protect your account with a code from your phone.";
    startBtn.classList.remove("hidden");
  }
}

startBtn.addEventListener("click", async function () {
  showMessage("", true);
  startBtn.disabled = true;

  try {
    const result = await postJson("/api/2fa/setup");

    if (result.status === 401) {
      window.location.href = "index.html";
      return;
    }

    if (!result.ok) {
      showMessage(result.data.error || "Could not start setup.", true);
      return;
    }

    qrEl.src = result.data.qr;
    secretEl.textContent = result.data.secret;
    setupBox.classList.remove("hidden");
    startBtn.classList.add("hidden");
    codeInput.focus();
  } catch (err) {
    showMessage("Network problem. Please try again.", true);
  } finally {
    startBtn.disabled = false;
  }
});

enableForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  showMessage("", true);

  const code = codeInput.value.trim();

  if (!/^\d{6}$/.test(code)) {
    showMessage("Enter the 6-digit code from your app.", true);
    return;
  }

  enableBtn.disabled = true;

  try {
    const result = await postJson("/api/2fa/enable", { code: code });

    if (result.status === 401) {
      window.location.href = "index.html";
      return;
    }

    if (!result.ok) {
      showMessage(result.data.error || "Could not turn on.", true);
      codeInput.value = "";
      return;
    }

    qrEl.removeAttribute("src");
    secretEl.textContent = "";
    showMessage("2-step verification is now on.", false);
    await loadStatus();
  } catch (err) {
    showMessage("Network problem. Please try again.", true);
  } finally {
    enableBtn.disabled = false;
  }
});

loadStatus();
