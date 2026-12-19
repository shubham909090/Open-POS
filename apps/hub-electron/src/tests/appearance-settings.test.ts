import { describe, expect, it } from "vitest";
import WebSocket from "ws";

import {
  createTestServer,
  listenForWebSockets,
  pairTestDevice,
  setTestManagerPin,
  waitForSocketMessage,
  waitForSocketOpen
} from "./api-server-helpers.js";

describe("restaurant appearance", () => {
  it("is shared with every device: captains change it, every role reads it and hears the change live", async () => {
    const { app } = createTestServer();
    await setTestManagerPin(app);
    const kitchen = await pairTestDevice(app, "kitchen", "Kitchen tablet");
    const waiter = await pairTestDevice(app, "waiter", "Waiter phone");
    const captain = await pairTestDevice(app, "captain", "Captain phone");

    const initial = await app.inject({ method: "GET", url: "/settings/appearance", headers: { "x-device-token": waiter.token } });
    expect(initial.json()).toEqual({ appearance: { mode: "light", themeId: "petrol" } });

    const denied = await app.inject({ method: "PUT", url: "/settings/appearance", headers: { "x-device-token": waiter.token }, payload: { mode: "dark", themeId: "ocean" } });
    expect(denied.statusCode).toBe(403);
    const invalid = await app.inject({ method: "PUT", url: "/settings/appearance", headers: { "x-device-token": captain.token }, payload: { mode: "dim", themeId: "ocean" } });
    expect(invalid.statusCode).toBe(400);

    const socket = new WebSocket(`${await listenForWebSockets(app)}/realtime?token=${encodeURIComponent(kitchen.token)}`);
    try {
      await waitForSocketOpen(socket);
      const pushed = waitForSocketMessage<{ type: string; result: unknown }>(socket, (message) => message.type === "appearance.updated");
      const saved = await app.inject({ method: "PUT", url: "/settings/appearance", headers: { "x-device-token": captain.token }, payload: { mode: "dark", themeId: "ocean" } });
      expect(saved.json()).toEqual({ appearance: { mode: "dark", themeId: "ocean" } });
      expect(await pushed).toEqual({ type: "appearance.updated", result: { appearance: { mode: "dark", themeId: "ocean" } } });
    } finally {
      socket.close();
    }

    const reread = await app.inject({ method: "GET", url: "/settings/appearance", headers: { "x-device-token": kitchen.token } });
    expect(reread.json()).toEqual({ appearance: { mode: "dark", themeId: "ocean" } });
    await app.close();
  });
});
