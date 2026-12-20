import { api, ApiError } from "../api.js";
import type { Contact } from "@securecall/shared";
import { icons } from "./icons.js";

export interface ContactsViewOptions {
  onCallContact: (userId: string, username: string) => void;
  onLogout: () => void;
}

export function renderContactsView(container: HTMLElement, options: ContactsViewOptions): void {
  let contacts: Contact[] = [];
  let isLoading = true;
  let errorMessage = "";
  let successMessage = "";
  let generatedInviteCode = "";

  async function loadContacts() {
    isLoading = true;
    errorMessage = "";
    render();

    try {
      contacts = await api.getContacts();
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
          <span class="brand-mark">${icons.shield(18)}</span>
          <span class="brand-title">SecureCall</span>
        </div>
        <div class="user-badge">
          <span class="username-tag" title="Signed in as @${user?.username || "user"}">
            <span class="avatar">${(user?.username || "u").charAt(0).toUpperCase()}</span>
            <span class="hide-sm">@${user?.username || "user"}</span>
          </span>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-logout" title="Log out">${icons.logout(16)} Logout</button>
        </div>
      </header>

      ${errorMessage ? `<div class="alert alert-error">${errorMessage}</div>` : ""}
      ${successMessage ? `<div class="alert alert-success">${successMessage}</div>` : ""}

      <!-- Contacts List Card -->
      <section class="card">
        <div class="contacts-header">
          <h3 class="card-title">Contacts <span class="count">${contacts.length}</span></h3>
          <button type="button" class="btn btn-ghost btn-sm btn-icon" id="btn-refresh" title="Refresh contacts" aria-label="Refresh contacts">${icons.refresh(16)}</button>
        </div>

        ${
          isLoading
            ? `<div class="loading-contacts"><span class="spinner"></span>Loading contacts...</div>`
            : contacts.length === 0
            ? `<div class="empty-contacts">${icons.users(36)}<strong>No contacts yet</strong><span>Add a user below or generate an invite code to get started.</span></div>`
            : `
            <div class="contacts-list">
              ${contacts
                .map(
                  (c) => `
                <div class="contact-item">
                  <div class="contact-info">
                    <div class="avatar">${c.username.charAt(0).toUpperCase()}</div>
                    <span class="contact-name">${c.username}<span class="contact-handle">@${c.username}</span></span>
                  </div>
                  <button type="button" class="btn btn-success btn-sm btn-call" data-user-id="${c.userId}" data-username="${c.username}" aria-label="Voice call ${c.username}">
                    ${icons.phone(15)} Call
                  </button>
                </div>
              `
                )
                .join("")}
            </div>
          `
        }
      </section>

      <!-- Action Card: Add Contact & Invites -->
      <section class="card">
        <p class="section-label">Add contact</p>
        <form id="add-contact-form" class="inline-form">
          <input
            class="form-input"
            id="contact-username"
            type="text"
            placeholder="Username to add"
            aria-label="Username to add"
            required
          />
          <button type="submit" class="btn btn-primary" id="btn-add-contact">${icons.userPlus(16)} Add</button>
        </form>

        <div class="divider"></div>

        <div class="invite-row">
          <p>SecureCall is invite-only. Create a one-time code for a friend.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-gen-invite">${icons.ticket(15)} Generate Invite Code</button>
        </div>

        ${
          generatedInviteCode
            ? `
          <div class="invite-box">
            <span class="invite-code">${generatedInviteCode}</span>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-invite">Copy</button>
          </div>
        `
            : ""
        }
      </section>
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
