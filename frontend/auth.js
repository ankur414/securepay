const form = document.getElementById("auth-form");
const tabLogin = document.getElementById("tab-login");
const tabRegister = document.getElementById("tab-register");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const submitBtn = document.getElementById("submit-btn");
const messageEl = document.getElementById("message");
const codeForm = document.getElementById("code-form");
const loginCode = document.getElementById("login-code");
const codeBtn = document.getElementById("code-btn");
const codeBack = document.getElementById("code-back");
const codeMessage = document.getElementById("code-message");
const tabsEl = document.querySelector(".tabs");

let mode = "login";

function setMode(newMode) {
  mode = newMode;
  tabLogin.classList.toggle("active", mode === "login");
  tabRegister.classList.toggle("active", mode === "register");
  submitBtn.textContent = mode === "login" ? "Login" : "Create account";
  passwordInput.autocomplete = mode === "login" ? "current-password" : "new-password";
  messageEl.textContent = "";
}

tabLogin.addEventListener("click", function () { setMode("login"); });
tabRegister.addEventListener("click", function () { setMode("register"); });

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  let data = {};
  try {
    data = await response.json();
  } catch (err) {
    data = {};
  }

  return { ok: response.ok, data: data };
}

function showCodeStep() {
  form.classList.add("hidden");
  tabsEl.classList.add("hidden");
  codeForm.classList.remove("hidden");
  codeMessage.textContent = "";
  loginCode.value = "";
  loginCode.focus();
}

function showPasswordStep() {
  codeForm.classList.add("hidden");
  form.classList.remove("hidden");
  tabsEl.classList.remove("hidden");
  passwordInput.value = "";
  messageEl.textContent = "";
}

form.addEventListener("submit", async function (event) {
  event.preventDefault();

  const username = usernameInput.value.trim();
  const password = passwordInput.value;

  if (username === "" || password === "") {
    messageEl.textContent = "Please enter a username and password.";
    return;
  }

  submitBtn.disabled = true;
  messageEl.textContent = "";

  try {
    if (mode === "register") {
      const created = await postJson("/api/register", { username: username, password: password });
      if (!created.ok) {
        messageEl.textContent = created.data.error || "Could not create account.";
        return;
      }
    }

    const loggedIn = await postJson("/api/login", { username: username, password: password });
    if (!loggedIn.ok) {
      messageEl.textContent = loggedIn.data.error || "Login failed.";
      return;
    }

    if (loggedIn.data.twofa_required) {
      showCodeStep();
      return;
    }

    window.location.href = "dashboard.html";
  } catch (err) {
    messageEl.textContent = "Network problem. Please try again.";
  } finally {
    submitBtn.disabled = false;
  }
});

codeBack.addEventListener("click", showPasswordStep);

codeForm.addEventListener("submit", async function (event) {
  event.preventDefault();

  const code = loginCode.value.trim();

  if (!/^\d{6}$/.test(code) && !/^[0-9a-fA-F]{5}-?[0-9a-fA-F]{5}$/.test(code)) {
    codeMessage.textContent = "Enter the 6-digit code or a backup code.";
    return;
  }

  codeBtn.disabled = true;

  try {
    const result = await postJson("/api/login/2fa", { code: code });

    if (!result.ok) {
      codeMessage.textContent = result.data.error || "Verification failed.";
      loginCode.value = "";
      return;
    }

    window.location.href = "dashboard.html";
  } catch (err) {
    codeMessage.textContent = "Network problem. Please try again.";
  } finally {
    codeBtn.disabled = false;
  }
});
