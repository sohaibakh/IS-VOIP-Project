// Runs before every test file, so tests never see the developer's settings.

// loadConfig() doesn't read .env files when NODE_ENV is "test"
process.env.NODE_ENV = "test";

// Drop server settings exported in the developer's shell too
const SERVER_SETTINGS = /^(HOST|PORT|JWT_.*|SQLITE_.*|RATE_LIMIT_.*|RING_.*|WS_.*|STUN_.*|TURN_.*|PUSH_.*|FCM_.*|FIREBASE_.*|GOOGLE_APPLICATION_CREDENTIALS)$/;
for (const key of Object.keys(process.env)) {
  if (SERVER_SETTINGS.test(key)) delete process.env[key];
}

// Last line of defence: nothing in the suite may reach Google (or anyone else)
globalThis.fetch = async () => {
  throw new Error("Network access is disabled in tests; inject a fake fetch");
};
