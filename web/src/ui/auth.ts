import { api } from "../api.js";
import { find, logo, waveform } from "./dom.js";

export interface AuthViewOptions {
  onSuccess: () => void;
}

export function renderAuthView(container: HTMLElement, options: AuthViewOptions): void {
  let isRegisterMode = false;

  container.innerHTML = `
    <main class="auth">
      <section class="auth-hero">
        <div class="auth-hero-top">${logo}<span>Closed and invite-only</span></div>
        ${waveform}
        <div>
          <h1 class="display">Secure<br />Call</h1>
          <p class="lede">Private, end-to-end encrypted voice calls.</p>
        </div>
      </section>

      <section class="auth-panel">
        <div class="auth-form-wrap">
          <h2 class="title" id="auth-title"></h2>

          <div class="segmented" role="group" aria-label="Log in or register">
            <button type="button" id="tab-login">Log in</button>
            <button type="button" id="tab-register">Register</button>
          </div>

          <form id="auth-form">
            <div class="field">
              <label for="username">Username</label>
              <input id="username" type="text" required autocomplete="username" autocapitalize="none" spellcheck="false" />
            </div>
            <div class="field">
              <label for="password">Password</label>
              <input id="password" type="password" required />
              <p class="hint" id="password-hint">At least 8 characters</p>
            </div>
            <div class="reveal" id="invite-reveal">
              <div>
                <div class="field">
                  <label for="invite-code">Invite code</label>
                  <input id="invite-code" type="text" placeholder="sc_inv_…" autocomplete="off" autocapitalize="none" spellcheck="false" />
                </div>
              </div>
            </div>
            <p class="notice notice-error" id="auth-error" role="alert" hidden></p>
            <button type="submit" class="btn btn-primary btn-block" id="btn-submit"></button>
          </form>
        </div>
      </section>
    </main>
  `;

  const title = find(container, "#auth-title");
  const segmented = find(container, ".segmented");
  const tabLogin = find<HTMLButtonElement>(container, "#tab-login");
  const tabRegister = find<HTMLButtonElement>(container, "#tab-register");
  const username = find<HTMLInputElement>(container, "#username");
  const password = find<HTMLInputElement>(container, "#password");
  const passwordHint = find(container, "#password-hint");
  const inviteReveal = find(container, "#invite-reveal");
  const inviteCode = find<HTMLInputElement>(container, "#invite-code");
  const error = find(container, "#auth-error");
  const submit = find<HTMLButtonElement>(container, "#btn-submit");

  function showError(message: string) {
    error.textContent = message;
    error.hidden = !message;
  }

  function setMode(register: boolean) {
    isRegisterMode = register;
    title.textContent = register ? "Create account" : "Welcome back";
    segmented.classList.toggle("is-second", register);
    tabLogin.setAttribute("aria-pressed", String(!register));
    tabRegister.setAttribute("aria-pressed", String(register));
    password.autocomplete = register ? "new-password" : "current-password";
    passwordHint.hidden = !register;
    inviteReveal.classList.toggle("is-open", register);
    inviteCode.disabled = !register;
    inviteCode.required = register;
    submit.textContent = register ? "Create account" : "Log in";
    showError("");
  }

  tabLogin.addEventListener("click", () => setMode(false));
  tabRegister.addEventListener("click", () => setMode(true));

  find<HTMLFormElement>(container, "#auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const register = isRegisterMode;
    const credentials = { username: username.value.trim(), password: password.value };

    showError("");
    submit.disabled = tabLogin.disabled = tabRegister.disabled = true;
    submit.textContent = register ? "Creating account…" : "Logging in…";

    let message = "";
    try {
      if (register) {
        await api.register({ ...credentials, inviteCode: inviteCode.value.trim() });
      } else {
        await api.login(credentials);
      }
    } catch (err: unknown) {
      message = err instanceof Error && err.message ? err.message : "An unexpected error occurred";
    }

    submit.disabled = tabLogin.disabled = tabRegister.disabled = false;
    if (message) {
      submit.textContent = register ? "Create account" : "Log in";
      showError(message);
    } else {
      options.onSuccess();
    }
  });

  setMode(false);
  username.focus({ preventScroll: true });
}
