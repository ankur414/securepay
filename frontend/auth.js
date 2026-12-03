const form = document.getElementById("auth-form");
const tabLogin = document.getElementById("tab-login");
const tabRegister = document.getElementById("tab-register");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const submitBtn = document.getElementById("submit-btn");
const messageEl = document.getElementById("message");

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

    window.location.href = "dashboard.html";
  } catch (err) {
    messageEl.textContent = "Network problem. Please try again.";
  } finally {
    submitBtn.disabled = false;
  }
});
