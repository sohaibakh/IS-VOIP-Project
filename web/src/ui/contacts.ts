import { api, ApiError } from "../api.js";
import type { Contact } from "@securecall/shared";
import type { VerifiedKeyStore } from "@securecall/client-core";
import { find, icons, logo } from "./dom.js";

export interface ContactsViewOptions {
  onCallContact: (userId: string, username: string) => void;
  onLogout: () => void;
  verifiedKeys: VerifiedKeyStore;
}

export interface ContactsView {
  showNotice: (text: string, isError?: boolean) => void;
  refreshVerified: () => void;
}

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);

export function renderContactsView(container: HTMLElement, options: ContactsViewOptions): ContactsView {
  const shownIds = new Set<string>();
  let contacts: Contact[] = [];
  let verified = new Set<string>();

  container.innerHTML = `
    <div class="page">
      <header class="topbar">
        <div class="brand">${logo}<span>SecureCall</span></div>
        <div class="account">
          <span id="current-user"></span>
          <button type="button" class="btn btn-quiet" id="btn-logout">Log out</button>
        </div>
      </header>

      <main class="dashboard">
        <section aria-labelledby="contacts-title">
          <div class="section-head">
            <h1 class="display-sm" id="contacts-title">Contacts</h1>
            <button type="button" class="btn btn-quiet" id="btn-refresh">Refresh</button>
          </div>
          <p class="notice" id="notice" role="status" hidden></p>
          <ul class="contacts" id="contacts-list"></ul>
          <p class="empty" id="contacts-empty">Loading contacts…</p>
        </section>

        <aside class="tools">
          <form class="tool" id="add-contact-form">
            <h2>Add a contact</h2>
            <div class="field">
              <label for="contact-username">Username</label>
              <input id="contact-username" type="text" required autocomplete="off" autocapitalize="none" spellcheck="false" />
            </div>
            <button type="submit" class="btn btn-primary btn-block" id="btn-add-contact">Add contact</button>
          </form>

          <div class="tool">
            <h2>Invite someone</h2>
            <p>Each person needs an invite code to register.</p>
            <div>
              <div class="reveal" id="invite-reveal">
                <div>
                  <div class="invite">
                    <code id="invite-code"></code>
                    <button type="button" class="btn btn-quiet" id="btn-copy-invite">Copy</button>
                  </div>
                </div>
              </div>
              <button type="button" class="btn btn-outline btn-block" id="btn-gen-invite">Generate invite code</button>
            </div>
          </div>
        </aside>
      </main>
    </div>
  `;

  const notice = find(container, "#notice");
  const list = find(container, "#contacts-list");
  const empty = find(container, "#contacts-empty");
  const refresh = find<HTMLButtonElement>(container, "#btn-refresh");
  const usernameInput = find<HTMLInputElement>(container, "#contact-username");
  const addButton = find<HTMLButtonElement>(container, "#btn-add-contact");
  const inviteReveal = find(container, "#invite-reveal");
  const inviteCode = find(container, "#invite-code");
  const inviteButton = find<HTMLButtonElement>(container, "#btn-gen-invite");
  const copyButton = find<HTMLButtonElement>(container, "#btn-copy-invite");

  find(container, "#current-user").textContent = `@${api.getCurrentUser()?.username ?? "user"}`;
  inviteReveal.inert = true;

  function showNotice(text: string, isError = false) {
    notice.textContent = text;
    notice.hidden = !text;
    notice.classList.toggle("notice-error", isError);
  }

  function contactRow(contact: Contact): HTMLLIElement {
    const row = document.createElement("li");
    row.className = "contact";
    row.innerHTML = `
      <span class="monogram" aria-hidden="true"></span>
      <span class="contact-name"><span class="contact-handle"></span></span>
      <button type="button" class="btn btn-primary btn-call">${icons.phone}Voice Call</button>
    `;
    find(row, ".monogram").textContent = contact.username.charAt(0).toUpperCase();
    find(row, ".contact-handle").textContent = `@${contact.username}`;
    if (verified.has(contact.userId)) markVerified(row, contact);
    const button = find(row, ".btn-call");
    button.setAttribute("aria-label", `Voice Call @${contact.username}`);
    button.addEventListener("click", () => options.onCallContact(contact.userId, contact.username));
    return row;
  }

  function markVerified(row: HTMLElement, contact: Contact) {
    const badge = document.createElement("span");
    badge.className = "verified-badge";
    badge.title = "You compared safety codes with this contact";
    badge.textContent = "✓ Verified";
    find(row, ".contact-name").append(badge);

    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "btn btn-quiet btn-reset-key";
    reset.title = "Use after the contact reinstalled the app or got a new device";
    reset.setAttribute("aria-label", `Reset key of @${contact.username}`);
    reset.textContent = "Reset key";
    reset.addEventListener("click", async () => {
      reset.disabled = true;
      try {
        await options.verifiedKeys.remove(contact.userId);
        verified.delete(contact.userId);
        renderList();
        showNotice(`Verification reset for @${contact.username}. Compare safety codes on your next call.`);
      } catch {
        reset.disabled = false;
        showNotice("Could not reset the verification", true);
      }
    });
    row.insertBefore(reset, find(row, ".btn-call"));
  }

  async function loadVerified() {
    const next = new Set<string>();
    await Promise.all(
      contacts.map(async ({ userId }) => {
        try {
          if ((await options.verifiedKeys.get(userId)).length > 0) next.add(userId);
        } catch {
          // Unreadable: shown as not verified
        }
      })
    );
    verified = next;
  }

  function renderList() {
    let entering = 0;
    list.replaceChildren(
      ...contacts.map((contact) => {
        const row = contactRow(contact);
        // Only rows the user has not seen yet animate in
        if (!shownIds.has(contact.userId)) {
          shownIds.add(contact.userId);
          row.classList.add("enter");
          row.style.setProperty("--i", String(Math.min(entering++, 6)));
        }
        return row;
      })
    );
    empty.hidden = contacts.length > 0;
    empty.textContent = "No contacts yet. Add someone by username, or send them an invite code.";
  }

  async function loadContacts() {
    refresh.disabled = true;
    try {
      contacts = await api.getContacts();
      await loadVerified();
      renderList();
    } catch (err: unknown) {
      if (shownIds.size === 0) empty.textContent = "Contacts could not be loaded.";
      showNotice(errorText(err, "Failed to load contacts list"), true);
    } finally {
      refresh.disabled = false;
    }
  }

  find(container, "#btn-logout").addEventListener("click", () => options.onLogout());

  refresh.addEventListener("click", () => {
    showNotice("");
    void loadContacts();
  });

  find<HTMLFormElement>(container, "#add-contact-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = usernameInput.value.trim();
    if (!username) return;

    showNotice("");
    addButton.disabled = true;
    try {
      const added = await api.addContact(username);
      usernameInput.value = "";
      showNotice(`Added @${added.username} to contacts`);
      await loadContacts();
    } catch (err: unknown) {
      showNotice(errorText(err, "Failed to add contact"), true);
    } finally {
      addButton.disabled = false;
    }
  });

  inviteButton.addEventListener("click", async () => {
    inviteButton.disabled = true;
    try {
      inviteCode.textContent = (await api.createInvite()).code;
      inviteReveal.classList.add("is-open");
      inviteReveal.inert = false;
      copyButton.textContent = "Copy";
      showNotice("");
    } catch (err: unknown) {
      showNotice(errorText(err, "Failed to generate invite code"), true);
    } finally {
      inviteButton.disabled = false;
    }
  });

  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(inviteCode.textContent ?? "");
      copyButton.textContent = "Copied";
    } catch {
      // The clipboard needs https or localhost; select the code so it can be copied by hand
      getSelection()?.selectAllChildren(inviteCode);
      copyButton.textContent = "Selected";
    }
    setTimeout(() => (copyButton.textContent = "Copy"), 2000);
  });

  void loadContacts();
  return { showNotice, refreshVerified: () => void loadVerified().then(renderList) };
}
