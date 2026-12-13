import { onlineManager } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { createHubQueryClient } from "../renderer/lib/query-client.js";

describe("Hub query client", () => {
  afterEach(() => onlineManager.setOnline(true));

  it("still sends Hub requests when the OS reports no internet", async () => {
    onlineManager.setOnline(false);
    const client = createHubQueryClient();
    const mutation = client.getMutationCache().build(client, { mutationFn: async () => "sent" });

    await expect(mutation.execute(undefined)).resolves.toBe("sent");
    await expect(client.fetchQuery({ queryKey: ["bootstrap"], queryFn: async () => "loaded" })).resolves.toBe("loaded");
  });
});
