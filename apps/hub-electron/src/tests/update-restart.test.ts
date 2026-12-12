import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { UPDATE_FAILURE_FILE, writeWindowsInstallerHandoff } from "../update/windows-update-handoff.js";

// Exercise the real generated helper. Only the installer and Hub executable are
// stand-ins. Never launch the installed app or write to its update directory.
const windows = process.platform === "win32";
const shell = windows ? "powershell.exe" : process.env.GPOS_TEST_PWSH;
describe.runIf(Boolean(shell))("update restart verification in PowerShell", () => {
  async function run(options: { version: string; installerOpensApp?: boolean; exitCode?: number }) {
    const dir = mkdtempSync(join(tmpdir(), "gpos-restart-"));
    const attempt = join(dir, "handoff-fixture");
    const scriptPath = join(attempt, "install.ps1");
    const app = join(dir, windows ? "fixture-hub.cmd" : "fixture-hub");
    const plan = writeWindowsInstallerHandoff({
      scriptPath, logPath: join(dir, "install.log"), appExecutablePath: app,
      parentPid: 2147483646, expectedVersion: "0.2.0",
      installer: { filePath: process.execPath, args: ["installer.cjs"] }
    });
    const receipt = join(attempt, "started-version");
    writeFileSync(plan.handoff!.decisionPath, "go");
    writeFileSync(join(dir, "installer.cjs"), [
      'const fs = require("node:fs");',
      options.installerOpensApp ? `fs.writeFileSync(${JSON.stringify(receipt)}, ${JSON.stringify(options.version)});` : "",
      `process.exit(${options.exitCode ?? 0});`
    ].join("\n"));
    writeFileSync(app, windows
      ? `@echo off\r\necho reopened>>"${dir}\\launches"\r\n>"${receipt}" echo ${options.version}\r\n`
      : `#!/bin/sh\necho reopened >> "${dir}/launches"\necho ${options.version} > "${receipt}"\n`, { mode: 0o700 });
    try {
      const result = spawnSync(shell!, plan.args, {
        cwd: dir, encoding: "utf8", timeout: 20_000, windowsHide: true
      });
      if (result.error) throw result.error;
      const read = (file: string) => existsSync(file) ? readFileSync(file, "utf8").trim() : "";
      // Recovery starts the old app asynchronously. Wait for its final write
      // before reading the launch count or removing its working directory.
      if (options.exitCode) {
        await vi.waitFor(() => expect(read(receipt)).toBe(options.version), { timeout: 2500 });
      }
      return {
        code: result.status, log: read(plan.handoff!.startupLogPath), launches: read(join(dir, "launches")),
        error: read(join(dir, UPDATE_FAILURE_FILE)), output: result.stdout + result.stderr
      };
    } finally {
      // Windows may hold the directory until the fixture's cmd.exe exits.
      rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
    }
  }

  it("opens the verified installation when a successful installer fails to reopen Hub", async () => {
    const result = await run({ version: "0.2.0" });
    expect(result.launches, result.log + result.output).toBe("reopened");
    expect(result.log).toContain("Confirmed Hub 0.2.0");
    expect(result.code).toBe(0);
    expect(result.error).toBe("");
  }, 25_000);

  it("does not launch a duplicate if the new version already confirmed startup", async () => {
    const result = await run({ version: "0.2.0", installerOpensApp: true });
    expect(result.log, result.output).toContain("Confirmed Hub 0.2.0");
    expect(result.launches).toBe("");
    expect(result.code).toBe(0);
  }, 25_000);

  it("records installer failure and reopens the existing Hub", async () => {
    const result = await run({ version: "0.1.0", exitCode: 7 });
    expect(result.code, result.log + result.output).toBe(1);
    expect(result.error).toContain("exit code 7");
    expect(result.log).toContain("Reopening Hub after update failure");
    expect(result.launches).toBe("reopened");
  }, 25_000);

  it("rejects a zero exit followed by the previous version opening", async () => {
    const result = await run({ version: "0.1.0" });
    expect(result.code, result.log + result.output).toBe(1);
    expect(result.error).toContain("0.1.0");
    expect(result.error).toContain("0.2.0");
    expect(result.launches).toBe("reopened");
    expect(result.log).not.toContain("completed successfully");
  }, 25_000);
});
