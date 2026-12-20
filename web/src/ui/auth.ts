import { api, ApiError } from "../api.js";
import { icons } from "./icons.js";

export interface AuthViewOptions {
  onSuccess: () => void;
}

export function renderAuthView(container: HTMLElement, options: AuthViewOptions): void {
  let isRegisterMode = false;
  let errorMessage = "";

  function render() {
    container.innerHTML = `
      <div class="auth-shell">
      <div class="auth-hero">
        <div class="brand-mark brand-mark-lg">${icons.shield(30)}</div>
        <h1>SecureCall</h1>
        <p>Private, end-to-end encrypted voice calls</p>
      </div>

      <div class="card auth-card">
        <div class="tab-container" role="tablist">
          <button type="button" role="tab" aria-selected="${!isRegisterMode}" class="tab-btn ${!isRegisterMode ? "active" : ""}" id="tab-login">Log In</button>
          <button type="button" role="tab" aria-selected="${isRegisterMode}" class="tab-btn ${isRegisterMode ? "active" : ""}" id="tab-register">Register (Invite Only)</button>
        </div>

        ${errorMessage ? `<div class="alert alert-error">${errorMessage}</div>` : ""}

        <form id="auth-form">
          <div class="form-group">
            <label class="form-label" for="username">Username</label>
            <input class="form-input" id="username" type="text" placeholder="e.g. alice" required autocomplete="username" />
          </div>

          <div class="form-group">
            <label class="form-label" for="password">Password</label>
            <input class="form-input" id="password" type="password" placeholder="At least 8 characters" required autocomplete="${isRegisterMode ? "new-password" : "current-password"}" />
          </div>

          ${
            isRegisterMode
              ? `
            <div class="form-group">
              <label class="form-label" for="invite-code">Invite Code</label>
              <input class="form-input" id="invite-code" type="text" placeholder="sc_inv_..." required />
            </div>
          `
              : ""
          }

          <button type="submit" class="btn btn-primary btn-block" id="btn-submit">${isRegisterMode ? "Register Account" : "Log In"}</button>
        </form>
      </div>

      <p class="auth-footnote">${icons.lock(13)} Invite-only · Calls encrypted with WebRTC (DTLS-SRTP)</p>
      </div>
    `;

    // Attach listeners
    const tabLogin = container.querySelector("#tab-login") as HTMLButtonElement;
    const tabRegister = container.querySelector("#tab-register") as HTMLButtonElement;
    const form = container.querySelector("#auth-form") as HTMLFormElement;
    const submitBtn = container.querySelector("#btn-submit") as HTMLButtonElement;

    tabLogin.addEventListener("click", () => {
      if (isRegisterMode) {
        isRegisterMode = false;
        errorMessage = "";
        render();
      }
    });

    tabRegister.addEventListener("click", () => {
      if (!isRegisterMode) {
        isRegisterMode = true;
        errorMessage = "";
        render();
      }
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errorMessage = "";

      const usernameInput = container.querySelector("#username") as HTMLInputElement;
      const passwordInput = container.querySelector("#password") as HTMLInputElement;
      const inviteCodeInput = container.querySelector("#invite-code") as HTMLInputElement | null;

      const username = usernameInput.value.trim();
      const password = passwordInput.value;
      const inviteCode = inviteCodeInput ? inviteCodeInput.value.trim() : "";

      submitBtn.disabled = true;
      submitBtn.innerText = isRegisterMode ? "Registering..." : "Logging in...";

      try {
        if (isRegisterMode) {
          await api.register({ username, password, inviteCode });
        } else {
          await api.login({ username, password });
        }
        options.onSuccess();
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          errorMessage = err.message;
        } else if (err instanceof Error) {
          errorMessage = err.message;
        } else {
          errorMessage = "An unexpected error occurred";
        }
        submitBtn.disabled = false;
        submitBtn.innerText = isRegisterMode ? "Register Account" : "Log In";
        render();
      }
    });
  }

  render();
}
