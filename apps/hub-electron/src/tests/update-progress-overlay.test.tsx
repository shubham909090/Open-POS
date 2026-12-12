// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { UpdateProgressOverlay } from "../renderer/components/advanced/update-progress-overlay.js";

afterEach(cleanup);

it("keeps service controls outside the modal focus scope until the update finishes", async () => {
  const { rerender } = render(<><button data-update-trigger>New order</button><UpdateProgressOverlay open /></>);
  const progress = await screen.findByRole("dialog", { name: "Updating Hub…" });
  const serviceButton = screen.getByText("New order");
  expect(serviceButton.closest('[aria-hidden="true"]')).toBeTruthy();
  serviceButton.focus();
  await waitFor(() => expect(progress.contains(document.activeElement)).toBe(true));
  fireEvent.keyDown(progress, { key: "Escape" });
  expect(screen.getByRole("dialog", { name: "Updating Hub…" })).toBeTruthy();
  rerender(<><button data-update-trigger>New order</button><UpdateProgressOverlay open={false} /></>);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(serviceButton.closest('[aria-hidden="true"]')).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(serviceButton));
});

it("uses actual download progress and only marks the backup complete at install", () => {
  const online = {
    enabled: true, currentVersion: "0.1.0", availableVersion: "0.2.0", downloadPercent: 43,
    message: null, checkedAt: null, status: "downloading" as const
  };
  const { rerender } = render(<UpdateProgressOverlay open online={online} />);
  expect(screen.getByRole<HTMLProgressElement>("progressbar", { name: "Update download" }).value).toBe(43);
  expect(screen.getByText("Version 0.2.0")).toBeTruthy();
  expect(screen.getByText("Download update").closest("li")?.getAttribute("aria-current")).toBe("step");
  rerender(<UpdateProgressOverlay open online={{ ...online, status: "downloaded" }} />);
  expect(screen.getByText("Save a database backup").closest("li")?.getAttribute("aria-current")).toBe("step");
  expect(screen.queryByRole("progressbar")).toBeNull();
  rerender(<UpdateProgressOverlay open online={{ ...online, status: "installing" }} />);
  expect(screen.getAllByText("Complete")).toHaveLength(3);
});
