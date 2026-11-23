import type Database from "better-sqlite3";

export interface UserRecord {
  id: string;
  username: string;
  password_hash: string;
  created_at: string;
}

export interface InviteCodeRecord {
  code: string;
  created_by: string | null;
  used_by: string | null;
  created_at: string;
  used_at: string | null;
}

export interface ContactRecord {
  user_id: string;
  contact_id: string;
  created_at: string;
}

export interface DeviceRecord {
  id: string;
  user_id: string;
  platform: "android" | "ios" | "web";
  token: string;
  created_at: string;
}

export class Repository {
  constructor(private db: Database.Database) {}

  findUserById(id: string): UserRecord | undefined {
    return this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRecord | undefined;
  }

  findUserByUsername(username: string): UserRecord | undefined {
    return this.db.prepare("SELECT * FROM users WHERE username = ?").get(username) as UserRecord | undefined;
  }

  findInviteCode(code: string): InviteCodeRecord | undefined {
    return this.db.prepare("SELECT * FROM invite_codes WHERE code = ?").get(code) as InviteCodeRecord | undefined;
  }

  createInviteCode(code: string, createdBy: string | null = null): InviteCodeRecord {
    const now = new Date().toISOString();
    this.db.prepare(
      "INSERT INTO invite_codes (code, created_by, used_by, created_at, used_at) VALUES (?, ?, NULL, ?, NULL)"
    ).run(code, createdBy, now);

    return {
      code,
      created_by: createdBy,
      used_by: null,
      created_at: now,
      used_at: null
    };
  }

  countUnusedInvitesByUserId(userId: string): number {
    const row = this.db.prepare(
      "SELECT COUNT(*) as count FROM invite_codes WHERE created_by = ? AND used_by IS NULL"
    ).get(userId) as { count: number };
    return row.count;
  }

  registerUserWithInvite(params: {
    userId: string;
    username: string;
    passwordHash: string;
    inviteCode: string;
  }): UserRecord {
    const tx = this.db.transaction(() => {
      const invite = this.db.prepare("SELECT * FROM invite_codes WHERE code = ?").get(params.inviteCode) as InviteCodeRecord | undefined;
      if (!invite) {
        throw new Error("INVITE_NOT_FOUND");
      }
      if (invite.used_by !== null) {
        throw new Error("INVITE_ALREADY_USED");
      }

      const existingUser = this.db.prepare("SELECT id FROM users WHERE username = ?").get(params.username);
      if (existingUser) {
        throw new Error("USERNAME_TAKEN");
      }

      const now = new Date().toISOString();

      this.db.prepare(
        "INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)"
      ).run(params.userId, params.username, params.passwordHash, now);

      this.db.prepare(
        "UPDATE invite_codes SET used_by = ?, used_at = ? WHERE code = ?"
      ).run(params.userId, now, params.inviteCode);

      return {
        id: params.userId,
        username: params.username,
        password_hash: params.passwordHash,
        created_at: now
      };
    });

    return tx();
  }

  addContact(userId: string, contactId: string): void {
    const now = new Date().toISOString();
    this.db.prepare(
      "INSERT OR IGNORE INTO contacts (user_id, contact_id, created_at) VALUES (?, ?, ?)"
    ).run(userId, contactId, now);
  }

  getContacts(userId: string): Array<{ userId: string; username: string }> {
    return this.db.prepare(`
      SELECT u.id as userId, u.username
      FROM contacts c
      JOIN users u ON c.contact_id = u.id
      WHERE c.user_id = ?
      ORDER BY u.username ASC
    `).all(userId) as Array<{ userId: string; username: string }>;
  }

  /**
   * Saves a push token for a user. If the token is already stored (same
   * phone, maybe a different account logged in now), it is moved to this
   * user and keeps its id.
   */
  registerDevice(params: { id: string; userId: string; platform: DeviceRecord["platform"]; token: string }): DeviceRecord {
    const now = new Date().toISOString();
    return this.db.prepare(`
      INSERT INTO devices (id, user_id, platform, token, created_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(token) DO UPDATE SET
        user_id = excluded.user_id,
        platform = excluded.platform,
        created_at = excluded.created_at
      RETURNING *
    `).get(params.id, params.userId, params.platform, params.token, now) as DeviceRecord;
  }

  getDevicesForUser(userId: string): DeviceRecord[] {
    return this.db.prepare("SELECT * FROM devices WHERE user_id = ? ORDER BY created_at ASC").all(userId) as DeviceRecord[];
  }

  /** Used when FCM reports a token as no longer valid. */
  deleteDeviceByToken(token: string): void {
    this.db.prepare("DELETE FROM devices WHERE token = ?").run(token);
  }

  /** Deletes a device only if it belongs to the user. Returns false otherwise. */
  deleteDeviceForUser(id: string, userId: string): boolean {
    const result = this.db.prepare("DELETE FROM devices WHERE id = ? AND user_id = ?").run(id, userId);
    return result.changes > 0;
  }
}
