import { api, ApiError } from "../api.js";

export interface AuthViewOptions {
  onSuccess: () => void;
}

export function renderAuthView(container: HTMLElement, options: AuthViewOptions): void {
  let isRegisterMode = false;
  let errorMessage = "";

  function render() {
    container.innerHTML = `
      <div class="card" style="margin-top: 40px;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h2 style="font-size: 24px; font-weight: 700; margin-bottom: 6px;">SecureCall</h2>
          <p style="color: var(--text-secondary); font-size: 14px;">End-to-End Encrypted Voice Calling</p>
        </div>

        <div class="tab-container">
          <button type="button" class="tab-btn ${!isRegisterMode ? "active" : ""}" id="tab-login">Log In</button>
          <button type="button" class="tab-btn ${isRegisterMode ? "active" : ""}" id="tab-register">Register (Invite Only)</button>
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

          <button type="submit" class="btn btn-primary" id="btn-submit" style="width: 100%; margin-top: 12px; padding: 12px;">
            ${isRegisterMode ? "Register Account" : "Log In"}
          </button>
        </form>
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
