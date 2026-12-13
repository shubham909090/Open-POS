import { describe, expect, it } from "vitest";
import { createTestHub } from "./helpers.js";

describe("AuthService local device sessions", () => {
  it("authenticates the seeded admin token", () => {
    const { authService, database } = createTestHub();

    expect(authService.authenticate("test-admin-token")).toMatchObject({
      id: "device-local-admin",
      role: "admin"
    });

    database.close();
  });

  it("refreshes last seen at most once a minute instead of writing on every request", () => {
    const { authService, database } = createTestHub();
    const lastSeen = () =>
      (database.db.prepare("SELECT last_seen_at FROM local_devices WHERE id = 'device-local-admin'").get() as { last_seen_at: string | null }).last_seen_at;
    const writes = () => (database.db.prepare("SELECT total_changes() AS n").get() as { n: number }).n;

    database.db.prepare("UPDATE local_devices SET last_seen_at = NULL WHERE id = 'device-local-admin'").run();
    authService.authenticate("test-admin-token");
    const first = lastSeen();
    expect(first).not.toBeNull();

    const before = writes();
    authService.authenticate("test-admin-token");
    authService.authenticate("test-admin-token");
    expect(writes()).toBe(before);
    expect(lastSeen()).toBe(first);

    const stale = new Date(Date.now() - 2 * 60_000).toISOString();
    database.db.prepare("UPDATE local_devices SET last_seen_at = ? WHERE id = 'device-local-admin'").run(stale);
    authService.authenticate("test-admin-token");
    expect(Date.parse(lastSeen() ?? "")).toBeGreaterThan(Date.parse(stale));

    database.close();
  });

  it("rotates the seeded admin token when env changes", () => {
    const { authService, database } = createTestHub();

    authService.seedAdminDevice("rotated-admin-token");

    expect(authService.authenticate("rotated-admin-token")).toMatchObject({
      id: "device-local-admin",
      role: "admin"
    });
    expect(() => authService.authenticate("test-admin-token")).toThrow("Invalid or revoked device token");

    database.close();
  });

  it("exchanges a pairing code once and rejects reuse", () => {
    const { authService, database } = createTestHub();

    const pairing = authService.createPairingCode({
      deviceName: "Waiter phone",
      role: "waiter",
      expiresInMinutes: 10
    });
    const device = authService.exchangePairingCode({
      code: pairing.code,
      deviceName: "Waiter phone 1"
    });

    expect(device.role).toBe("waiter");
    expect(authService.authenticate(device.token)).toMatchObject({ role: "waiter" });
    expect(() =>
      authService.exchangePairingCode({
        code: pairing.code,
        deviceName: "Waiter phone 2"
      })
    ).toThrow("Pairing code is invalid");

    database.close();
  });

  it("revokes paired devices", () => {
    const { authService, database } = createTestHub();
    const pairing = authService.createPairingCode({
      deviceName: "Kitchen screen",
      role: "kitchen",
      expiresInMinutes: 10
    });
    const device = authService.exchangePairingCode({
      code: pairing.code,
      deviceName: "Kitchen screen"
    });

    authService.revokeDevice(device.deviceId, {});

    expect(() => authService.authenticate(device.token)).toThrow("Invalid or revoked device token");

    database.close();
  });
});
