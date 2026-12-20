import { api, ApiError } from "../api.js";
import type { Contact } from "@securecall/shared";
import type { VerifiedKeyStore } from "@securecall/client-core";

export interface ContactsViewOptions {
  onCallContact: (userId: string, username: string) => void;
  onLogout: () => void;
  verifiedKeys?: VerifiedKeyStore;
  /** Why the last call was blocked, if it was. */
  securityNotice?: string;
  onDismissSecurityNotice?: () => void;
}

export function renderContactsView(container: HTMLElement, options: ContactsViewOptions): void {
  let contacts: Contact[] = [];
  let isLoading = true;
  let errorMessage = "";
  let successMessage = "";
  let generatedInviteCode = "";
  let verified = new Set<string>();
  let securityNotice = options.securityNotice ?? "";

  async function loadVerified() {
    const store = options.verifiedKeys;
    if (!store) return;
    const next = new Set<string>();
    await Promise.all(
      contacts.map(async (c) => {
        try {
          if ((await store.get(c.userId)).length > 0) next.add(c.userId);
        } catch {
          // Unreadable: shown as not verified
        }
      })
    );
    verified = next;
  }

  async function loadContacts() {
    isLoading = true;
    errorMessage = "";
    render();

    try {
      contacts = await api.getContacts();
      await loadVerified();
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        errorMessage = err.message;
      } else {
        errorMessage = "Failed to load contacts list";
      }
    } finally {
      isLoading = false;
      render();
    }
  }

  function render() {
    const user = api.getCurrentUser();

    container.innerHTML = `
      <header class="app-header">
        <div class="brand">
          <span class="brand-icon">🔒</span>
          <span class="brand-title">SecureCall</span>
        </div>
        <div class="user-badge">
          <span class="username-tag">👤 @${user?.username || "user"}</span>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-logout">Logout</button>
        </div>
      </header>

      ${
        securityNotice
          ? `<div class="alert alert-error security-notice" id="security-notice">
               <div>${escapeHtml(securityNotice)}</div>
               <button type="button" class="btn btn-secondary btn-sm" id="btn-dismiss-notice">Dismiss</button>
             </div>`
          : ""
      }
      ${errorMessage ? `<div class="alert alert-error">${errorMessage}</div>` : ""}
      ${successMessage ? `<div class="alert alert-success">${successMessage}</div>` : ""}

      <!-- Action Card: Add Contact & Invites -->
      <div class="card">
        <h3 style="font-size: 16px; font-weight: 700; margin-bottom: 12px;">Add Contact</h3>
        <form id="add-contact-form" style="display: flex; gap: 8px;">
          <input
            class="form-input"
            id="contact-username"
            type="text"
            placeholder="Username to add"
            required
            style="flex: 1;"
          />
          <button type="submit" class="btn btn-primary" id="btn-add-contact">Add Contact</button>
        </form>

        <div style="margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border-color); display: flex; align-items: center; justify-content: space-between;">
          <span style="font-size: 13px; color: var(--text-secondary);">Invite friends to SecureCall</span>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-gen-invite">Generate Invite Code</button>
        </div>

        ${
          generatedInviteCode
            ? `
          <div class="invite-box">
            <span>Invite: <strong>${generatedInviteCode}</strong></span>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-invite">Copy</button>
          </div>
        `
            : ""
        }
      </div>

      <!-- Contacts List Card -->
      <div class="card">
        <div class="contacts-header">
          <h3 style="font-size: 16px; font-weight: 700;">Contacts (${contacts.length})</h3>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-refresh">🔄 Refresh</button>
        </div>

        ${
          isLoading
            ? `<div style="text-align: center; padding: 24px; color: var(--text-secondary);">Loading contacts...</div>`
            : contacts.length === 0
            ? `<div class="empty-contacts">No contacts found. Add a user above or generate an invite code to get started.</div>`
            : `
            <div class="contacts-list">
              ${contacts
                .map(
                  (c) => `
                <div class="contact-item">
                  <div class="contact-info">
                    <div class="contact-avatar">${c.username.charAt(0).toUpperCase()}</div>
                    <span class="contact-name">@${c.username}</span>
                    ${verified.has(c.userId) ? `<span class="verified-badge" title="You compared safety codes with this contact">✓ Verified</span>` : ""}
                  </div>
                  <div class="contact-actions">
                  ${
                    verified.has(c.userId)
                      ? `<button type="button" class="btn btn-secondary btn-sm btn-reset-key" data-user-id="${c.userId}" data-username="${c.username}" title="Use after the contact reinstalled the app or got a new device">Reset key</button>`
                      : ""
                  }
                  <button type="button" class="btn btn-success btn-sm btn-call" data-user-id="${c.userId}" data-username="${c.username}">
                    📞 Voice Call
                  </button>
                  </div>
                </div>
              `
                )
                .join("")}
            </div>
          `
        }
      </div>
    `;

    // Attach event listeners
    const logoutBtn = container.querySelector("#btn-logout") as HTMLButtonElement | null;
    logoutBtn?.addEventListener("click", () => {
      api.clearSession();
      options.onLogout();
    });

    const refreshBtn = container.querySelector("#btn-refresh") as HTMLButtonElement | null;
    refreshBtn?.addEventListener("click", () => {
      loadContacts();
    });

    const genInviteBtn = container.querySelector("#btn-gen-invite") as HTMLButtonElement | null;
    genInviteBtn?.addEventListener("click", async () => {
      try {
        const invite = await api.createInvite();
        generatedInviteCode = invite.code;
        successMessage = "Invite code generated!";
        errorMessage = "";
        render();
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          errorMessage = err.message;
        } else {
          errorMessage = "Failed to generate invite code";
        }
        render();
      }
    });

    const copyInviteBtn = container.querySelector("#btn-copy-invite") as HTMLButtonElement | null;
    copyInviteBtn?.addEventListener("click", () => {
      if (generatedInviteCode) {
        navigator.clipboard.writeText(generatedInviteCode);
        copyInviteBtn.innerText = "Copied!";
        setTimeout(() => {
          if (copyInviteBtn) copyInviteBtn.innerText = "Copy";
        }, 2000);
      }
    });

    const addContactForm = container.querySelector("#add-contact-form") as HTMLFormElement | null;
    addContactForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = container.querySelector("#contact-username") as HTMLInputElement;
      const usernameToAdd = input.value.trim();
      if (!usernameToAdd) return;

      errorMessage = "";
      successMessage = "";

      try {
        const added = await api.addContact(usernameToAdd);
        successMessage = `Added @${added.username} to contacts!`;
        input.value = "";
        await loadContacts();
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          errorMessage = err.message;
        } else {
          errorMessage = "Failed to add contact";
        }
        render();
      }
    });

    container.querySelector("#btn-dismiss-notice")?.addEventListener("click", () => {
      securityNotice = "";
      options.onDismissSecurityNotice?.();
      render();
    });

    container.querySelectorAll(".btn-reset-key").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const userId = btn.getAttribute("data-user-id");
        const username = btn.getAttribute("data-username");
        if (!userId || !options.verifiedKeys) return;
        try {
          await options.verifiedKeys.remove(userId);
          verified.delete(userId);
          successMessage = `Verification reset for @${username}. Compare safety codes on your next call.`;
          errorMessage = "";
        } catch {
          errorMessage = "Could not reset the verification";
        }
        render();
      });
    });

    const callButtons = container.querySelectorAll(".btn-call");
    callButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const userId = btn.getAttribute("data-user-id");
        const username = btn.getAttribute("data-username");
        if (userId && username) {
          options.onCallContact(userId, username);
        }
      });
    });
  }

  loadContacts();
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}
