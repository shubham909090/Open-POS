import AdmZip from "adm-zip";
import { Buffer } from "node:buffer";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BackupService } from "../db/backup-service.js";
import { HubDatabase } from "../db/database.js";
import { currentDbSchemaVersion } from "../db/schema-version.js";
import { AuthService } from "../domain/auth-service.js";
import { OrderService } from "../domain/order-service.js";
import { AppUpdateService, type OnlineAppUpdater } from "../update/app-update-service.js";
import { PACKAGED_SQLITE_NATIVE_PATH, sha256, type OnlineUpdateMetadata, type UpdatePackageManifest } from "../update/update-package.js";

// These file-backed cases varied from 0.5 s to 10.3 s on native Windows CI.
// Keep the extra disk/backup budget local; other tests retain their normal limit.
const windowsBackupTimeout = process.platform === "win32" ? 30_000 : 5_000;

describe("AppUpdateService", () => {
  it("shows a persisted installer failure after Hub reopens", () => {
    const fixture = createFixture();
    try {
      const updateDir = join(fixture.root, "updates");
      mkdirSync(updateDir, { recursive: true });
      writeFileSync(join(updateDir, "app-update-state.json"), JSON.stringify({ pending: { version: "0.2.0" } }));
      writeFileSync(join(updateDir, "last-update-error.json"), JSON.stringify({ message: "Installer failed with exit code 7.", occurredAt: "2026-11-14T00:00:00Z" }));
      const service = createService(fixture, { onlineUpdater: createOnlineUpdater() });
      expect(service.status().online).toMatchObject({ status: "error", message: expect.stringContaining("Installer failed with exit code 7.") });
    } finally { fixture.close(); }
  });

  it("keeps Hub usable when the persisted failure report is incomplete", () => {
    const fixture = createFixture();
    try {
      const updateDir = join(fixture.root, "updates");
      mkdirSync(updateDir, { recursive: true });
      writeFileSync(join(updateDir, "app-update-state.json"), JSON.stringify({ pending: { version: "0.2.0" } }));
      writeFileSync(join(updateDir, "last-update-error.json"), "{unfinished");
      const service = createService(fixture, { onlineUpdater: createOnlineUpdater() });
      expect(service.status().online).toMatchObject({ status: "error", message: expect.stringContaining("previous update") });
    } finally { fixture.close(); }
  });

  it.each([
    ["the new version opened too slowly for the update helper", { current: { version: "0.1.0" } }],
    ["a newer version was installed by hand", { pending: { version: "0.0.9" } }]
  ])("forgets a failure report when %s", (_reason, state) => {
    const fixture = createFixture();
    try {
      const updateDir = join(fixture.root, "updates");
      const report = join(updateDir, "last-update-error.json");
      mkdirSync(updateDir, { recursive: true });
      writeFileSync(join(updateDir, "app-update-state.json"), JSON.stringify(state));
      writeFileSync(report, JSON.stringify({ message: "Could not confirm that Hub 0.1.0 opened." }));
      const service = createService(fixture, { onlineUpdater: createOnlineUpdater() });
      expect(service.status()).toMatchObject({ pending: undefined, online: { status: "idle", message: null } });
      expect(existsSync(report)).toBe(false);
    } finally { fixture.close(); }
  });

  it("reports an unapplied update after restarting the old version without a helper error report", async () => {
    const fixture = createFixture();
    try {
      const launchInstaller = vi.fn();
      const onlineUpdater = createOnlineUpdater({ downloadedInstallerPath: writeInstaller(fixture.root, "0.2.0") });
      const install = await createService(fixture, { onlineUpdater, launchInstaller, platform: "win32" }).installOnlineUpdate();
      if (!("installing" in install)) throw new Error("Expected the fixture update to start");

      const restarted = createService(fixture, { onlineUpdater, launchInstaller, platform: "win32" });
      expect(restarted.status()).toMatchObject({
        pending: { version: "0.2.0" },
        online: { status: "error", availableVersion: "0.2.0", lastBackupFileName: install.backup.fileName, message: expect.stringContaining("Hub is still running 0.1.0") }
      });
      expect(launchInstaller).toHaveBeenCalledTimes(1);
      restarted.confirmWindowReady();
      const confirmation = join(launchInstaller.mock.calls[0]?.[0].handoff.readyPath, "..", "started-version");
      expect(readFileSync(confirmation, "utf8")).toBe("0.1.0");
      const newer = createService(fixture, { appVersion: "0.3.0", onlineUpdater });
      expect(newer.status().online.status).toBe("idle");
      newer.confirmWindowReady();
      expect(readFileSync(confirmation, "utf8")).toBe("0.1.0");
    } finally { fixture.close(); }
  }, windowsBackupTimeout);

  it("keeps startup usable when an incomplete pending record has no version", () => {
    const fixture = createFixture();
    try {
      const updateDir = join(fixture.root, "updates");
      mkdirSync(updateDir, { recursive: true });
      const statePath = join(updateDir, "app-update-state.json");
      for (const state of ['{"pending":{}}', 'null', '{unfinished']) {
        writeFileSync(statePath, state);
        expect(createService(fixture, { onlineUpdater: createOnlineUpdater() }).status().online.status).toBe("idle");
        expect(readFileSync(statePath, "utf8")).toBe(state);
      }
    } finally { fixture.close(); }
  });
  // Creating the first real database/order fixture took 13 seconds on Windows
  // CI; allow cold-run setup time while keeping the active-order assertion.
  it("blocks one-click online update while running orders exist", async () => {
    const fixture = createFixture();
    const onlineUpdater = createOnlineUpdater();
    const service = createService(fixture, { onlineUpdater });
    fixture.orderService.submitOrder({
      tableId: "table-t1",
      captainId: "waiter-1",
      pax: 2,
      orderType: "dine_in",
      items: [{ menuItemId: "item-paneer-tikka", quantity: 1 }]
    });

    await expect(service.installOnlineUpdate()).rejects.toThrow("running order");

    expect(onlineUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(onlineUpdater.downloadUpdate).not.toHaveBeenCalled();

    fixture.close();
  }, 30_000);

  it("creates a pre-update backup before installing a one-click online update", async () => {
    const fixture = createFixture();
    const launchInstaller = vi.fn();
    const onlineUpdater = createOnlineUpdater({ availableVersion: "0.2.0", downloadedInstallerPath: writeInstaller(fixture.root, "0.2.0") });
    const service = createService(fixture, { onlineUpdater, launchInstaller, platform: "win32" });
    service.registerBaseline(writePackage(fixture.root, "0.1.0"));

    const result = await service.installOnlineUpdate();

    expect(result).toMatchObject({ installing: true, version: "0.2.0" });
    if (!("installing" in result)) throw new Error("Expected online update install to start");
    expect(existsSync(result.backup.path)).toBe(true);
    expect(onlineUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(onlineUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(launchInstaller).toHaveBeenCalledWith(expect.objectContaining({ filePath: expect.stringMatching(/HubUpdate\.exe$/) }));
    expect(service.status().online.status).toBe("installing");

    fixture.close();
  });

  it("keeps rollback state for one-click online updates when a current baseline exists", async () => {
    const fixture = createFixture();
    try {
      const launchInstaller = vi.fn();
      const onlineUpdater = createOnlineUpdater({ availableVersion: "0.2.0", downloadedInstallerPath: writeInstaller(fixture.root, "0.2.0") });
      const service = createService(fixture, { onlineUpdater, launchInstaller, platform: "win32" });
      service.registerBaseline(writePackage(fixture.root, "0.1.0"));
      const failurePath = join(fixture.root, "updates", "last-update-error.json");
      writeFileSync(failurePath, JSON.stringify({ message: "An older attempt failed", occurredAt: "2026-11-14T00:00:00Z" }));

      const result = await service.installOnlineUpdate();

      if (!("installing" in result)) throw new Error("Expected online update install to start");
      expect(result.recoveryScriptPath).toEqual(expect.stringContaining("Rollback Gaurav POS Update.cmd"));
      expect(existsSync(result.recoveryScriptPath ?? "")).toBe(true);
      expect(service.status()).toMatchObject({
        rollbackAvailable: true,
        current: { version: "0.1.0" },
        pending: { version: "0.2.0" },
        previous: {
          version: "0.1.0",
          preUpdateBackupFileName: result.backup.fileName,
          preUpdateBackupPath: result.backup.path
        },
        recoveryScriptPath: result.recoveryScriptPath
      });
      expect(service.status().pending?.installerPath).toContain("Gaurav POS Hub Setup 0.2.0.exe");

      const restartedService = createService(fixture, { appVersion: "0.2.0", onlineUpdater, launchInstaller: vi.fn(), platform: "win32" });
      expect(restartedService.status()).toMatchObject({
        baselineRegistered: true,
        current: { version: "0.2.0" },
        rollbackAvailable: true,
        previous: { version: "0.1.0" }
      });
      expect(restartedService.status().pending).toBeUndefined();
      expect(existsSync(failurePath)).toBe(false);
      expect(restartedService.status().online.status).toBe("idle");
      const attempt = launchInstaller.mock.calls[0]?.[0].handoff;
      const confirmation = join(attempt.readyPath, "..", "started-version");
      expect(existsSync(confirmation)).toBe(false);
      restartedService.confirmWindowReady();
      expect(readFileSync(confirmation, "utf8")).toBe("0.2.0");
    } finally {
      fixture.close();
    }
  }, windowsBackupTimeout);

  it("keeps the app open and reports a failed installer handoff", async () => {
    const fixture = createFixture();
    try {
      const exitApp = vi.fn();
      const onlineUpdater = createOnlineUpdater({ downloadedInstallerPath: writeInstaller(fixture.root, "0.2.0") });
      const service = createService(fixture, {
        onlineUpdater, exitApp, platform: "win32",
        launchInstaller: vi.fn().mockRejectedValue(new Error("Windows helper could not start"))
      });
      await expect(service.installOnlineUpdate()).rejects.toThrow("Windows helper could not start");
      expect(exitApp).not.toHaveBeenCalled();
      expect(service.status().pending).toBeUndefined();
      expect(service.status().online).toMatchObject({ status: "error", message: "Windows helper could not start" });
    } finally {
      fixture.close();
    }
  }, windowsBackupTimeout);

  it("rejects a one-click online update with incompatible DB metadata before downloading or backing up", async () => {
    const fixture = createFixture();
    const onlineUpdater = createOnlineUpdater({
      availableVersion: "0.2.0",
      metadata: { minSourceDbSchemaVersion: currentDbSchemaVersion() + 1 }
    });
    const service = createService(fixture, { onlineUpdater });

    await expect(service.installOnlineUpdate()).rejects.toThrow(`Update requires DB schema ${currentDbSchemaVersion() + 1}`);

    expect(onlineUpdater.readUpdateMetadata).toHaveBeenCalledWith("0.2.0");
    expect(onlineUpdater.downloadUpdate).not.toHaveBeenCalled();
    expect(existsSync(fixture.backupDir) ? readdirSync(fixture.backupDir) : []).toEqual([]);

    fixture.close();
  });

  it("keeps one-click online update locked after handing off to installer", async () => {
    const fixture = createFixture();
    const launchInstaller = vi.fn();
    const onlineUpdater = createOnlineUpdater({ availableVersion: "0.2.0", downloadedInstallerPath: writeInstaller(fixture.root, "0.2.0") });
    const service = createService(fixture, { onlineUpdater, launchInstaller, platform: "win32" });
    service.registerBaseline(writePackage(fixture.root, "0.1.0"));

    await service.installOnlineUpdate();

    await expect(service.installOnlineUpdate()).rejects.toThrow("already in progress");
    expect(onlineUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(launchInstaller).toHaveBeenCalledTimes(1);

    fixture.close();
  });

  it("reports up to date when the one-click online updater finds no newer version", async () => {
    const fixture = createFixture();
    const onlineUpdater = createOnlineUpdater({ updateAvailable: false });
    const service = createService(fixture, { onlineUpdater });

    const result = await service.installOnlineUpdate();

    expect(result).toEqual({ status: "up_to_date", currentVersion: "0.1.0" });
    expect(onlineUpdater.downloadUpdate).not.toHaveBeenCalled();
    expect(service.status().online.status).toBe("up_to_date");

    fixture.close();
  });

  it("installs one-click online updates without a rollback baseline and records the pending target", async () => {
    const fixture = createFixture();
    const launchInstaller = vi.fn();
    const onlineUpdater = createOnlineUpdater({ availableVersion: "0.2.0", downloadedInstallerPath: writeInstaller(fixture.root, "0.2.0") });
    const service = createService(fixture, { onlineUpdater, launchInstaller, platform: "win32" });

    const result = await service.installOnlineUpdate();

    if (!("installing" in result)) throw new Error("Expected online update install to start");
    expect(result.recoveryScriptPath).toBeUndefined();
    expect(onlineUpdater.readUpdateMetadata).toHaveBeenCalledWith("0.2.0");
    expect(onlineUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(launchInstaller).toHaveBeenCalledTimes(1);
    expect(service.status()).toMatchObject({
      baselineRegistered: false,
      rollbackAvailable: false,
      pending: { version: "0.2.0" }
    });

    const restartedService = createService(fixture, { appVersion: "0.2.0", onlineUpdater, launchInstaller: vi.fn(), platform: "win32" });
    expect(restartedService.status()).toMatchObject({
      baselineRegistered: true,
      current: { version: "0.2.0" },
      rollbackAvailable: false
    });
    expect(restartedService.status().pending).toBeUndefined();

    fixture.close();
  });

  it("blocks update install while running orders exist", async () => {
    const fixture = createFixture();
    const service = createService(fixture);
    service.registerBaseline(writePackage(fixture.root, "0.1.0"));
    fixture.orderService.submitOrder({
      tableId: "table-t1",
      captainId: "waiter-1",
      pax: 2,
      orderType: "dine_in",
      items: [{ menuItemId: "item-paneer-tikka", quantity: 1 }]
    });

    await expect(service.installUpdate(writePackage(fixture.root, "0.2.0"))).rejects.toThrow("running order");

    fixture.close();
  });

  it("creates a pre-update backup and rollback script before launching installer", async () => {
    const fixture = createFixture();
    const launchInstaller = vi.fn();
    const service = createService(fixture, { launchInstaller, platform: "win32" });
    service.registerBaseline(writePackage(fixture.root, "0.1.0"));

    const result = await service.installUpdate(writePackage(fixture.root, "0.2.0"));

    expect(existsSync(result.backup.path)).toBe(true);
    expect(existsSync(result.recoveryScriptPath)).toBe(true);
    expect(launchInstaller).toHaveBeenCalledWith(expect.objectContaining({
      filePath: expect.stringMatching(/HubUpdate\.exe$/)
    }));
    expect(service.status().rollbackAvailable).toBe(true);

    fixture.close();
  });

  it("launches Windows update installers through a separate Windows helper", async () => {
    const fixture = createFixture();
    const launchInstaller = vi.fn();
    const service = createService(fixture, { launchInstaller, platform: "win32" });
    service.registerBaseline(writePackage(fixture.root, "0.1.0"));

    await service.installUpdate(writePackage(fixture.root, "0.2.0"));

    const plan = launchInstaller.mock.calls[0]?.[0];
    expect(plan.filePath).toBe(join(plan.handoff.readyPath, "..", "HubUpdate.exe"));
    expect(plan.args).toEqual([
      expect.stringContaining("install-handoff.log"), String(process.pid), process.execPath,
      "0.2.0", expect.stringContaining("Gaurav POS Hub Setup 0.2.0.exe")
    ]);

    fixture.close();
  });

  it("registers the current package as the rollback baseline without launching installer", () => {
    const fixture = createFixture();
    const launchInstaller = vi.fn();
    const service = createService(fixture, { launchInstaller });

    const baseline = service.registerBaseline(writePackage(fixture.root, "0.1.0"));

    expect(baseline.version).toBe("0.1.0");
    expect(service.status().baselineRegistered).toBe(true);
    expect(launchInstaller).not.toHaveBeenCalled();

    fixture.close();
  });

  it("registers the current installer as the rollback baseline for first installs", () => {
    const fixture = createFixture();
    const launchInstaller = vi.fn();
    const service = createService(fixture, { launchInstaller, sqliteNativePath: fixture.sqliteNativePath });
    const installerPath = writeInstaller(fixture.root, "0.1.0");

    const baseline = service.registerInstallerBaseline(installerPath);

    expect(baseline.version).toBe("0.1.0");
    expect(baseline.packagePath).toBe(baseline.installerPath);
    expect(existsSync(baseline.installerPath)).toBe(true);
    expect(service.status().baselineRegistered).toBe(true);
    expect(launchInstaller).not.toHaveBeenCalled();

    fixture.close();
  });

  it("does not require unpacking the installer when registering a current rollback baseline", () => {
    const fixture = createFixture();
    const service = createService(fixture, { sqliteNativePath: fixture.sqliteNativePath });
    const installerPath = join(fixture.root, "Gaurav POS Hub Setup 0.1.0.exe");
    writeFileSync(installerPath, Buffer.from("MZ".padEnd(1024, "\0"), "binary"));

    const baseline = service.registerInstallerBaseline(installerPath);

    expect(baseline.version).toBe("0.1.0");
    expect(service.status().baselineRegistered).toBe(true);

    fixture.close();
  });

  it("rejects an installer baseline when the filename does not match the running version", () => {
    const fixture = createFixture();
    const service = createService(fixture, { sqliteNativePath: fixture.sqliteNativePath });

    expect(() => service.registerInstallerBaseline(writeInstaller(fixture.root, "0.0.9"))).toThrow("does not match running app");

    fixture.close();
  });

  it("returns a clean validation error when pasted installer path cannot be read", () => {
    const fixture = createFixture();
    const service = createService(fixture, { sqliteNativePath: fixture.sqliteNativePath });
    const installerPath = join(fixture.root, "Gaurav POS Hub Setup 0.1.0.exe");
    mkdirSync(installerPath);

    expect(() => service.registerInstallerBaseline(installerPath)).toThrow("Current installer file could not be read");

    fixture.close();
  });

  it("schedules rollback restore and launches cached previous installer", async () => {
    const fixture = createFixture();
    const launchInstaller = vi.fn();
    const service = createService(fixture, { launchInstaller, platform: "win32" });
    service.registerBaseline(writePackage(fixture.root, "0.1.0"));
    await service.installUpdate(writePackage(fixture.root, "0.2.0"));
    const recoveryScriptPath = join(fixture.root, "updates", "Rollback Gaurav POS Update.cmd");
    writeFileSync(recoveryScriptPath, "stale-pid-marker");

    const result = await service.rollback();

    expect(result.rollingBack).toBe(true);
    expect(existsSync(join(fixture.backupDir, "restore-pending.json"))).toBe(false);
    expect(launchInstaller).toHaveBeenLastCalledWith(expect.objectContaining({
      filePath: expect.stringMatching(/HubUpdate\.exe$/)
    }));
    const rollbackPlan = launchInstaller.mock.lastCall?.[0];
    expect(rollbackPlan.args.at(-1)).toContain("Rollback Gaurav POS Update.cmd");
    const rollbackScript = readFileSync(recoveryScriptPath, "utf8");
    expect(rollbackScript).not.toContain("stale-pid-marker");
    expect(decodePowerShellCommands(rollbackScript).some((command) => command.includes("Wait-Process -Id $env:GPOS_PARENT_PID"))).toBe(true);

    fixture.close();
  });

  it("finds a newer stable GitHub release update and ignores drafts/prereleases", async () => {
    const fixture = createFixture();
    const packagePath = writePackage(fixture.root, "0.2.0");
    const fetch = createGithubFetch({
      releases: [
        releaseFixture({ tagName: "hub-v0.3.0", prerelease: true, assetName: "Gaurav POS Hub-0.3.0.gpos-update.zip", bytes: readFileSync(packagePath) }),
        releaseFixture({ tagName: "hub-v0.2.0", assetName: "Gaurav POS Hub-0.2.0.gpos-update.zip", bytes: readFileSync(packagePath) })
      ]
    });
    const service = createService(fixture, { githubFetch: fetch });

    const result = await service.checkGithubLatest();

    expect(result.status).toBe("update_available");
    expect(result.latestVersion).toBe("0.2.0");
    expect(result.release?.tagName).toBe("hub-v0.2.0");
    expect(result.asset?.name).toBe("Gaurav POS Hub-0.2.0.gpos-update.zip");
    expect(result.installRequest).toEqual({
      tagName: "hub-v0.2.0",
      assetName: "Gaurav POS Hub-0.2.0.gpos-update.zip",
      expectedVersion: "0.2.0"
    });

    fixture.close();
  });

  it("returns up to date when the latest GitHub package is not newer", async () => {
    const fixture = createFixture();
    const packagePath = writePackage(fixture.root, "0.1.0");
    const service = createService(fixture, {
      githubFetch: createGithubFetch({
        releases: [releaseFixture({ tagName: "hub-v0.1.0", assetName: "Gaurav POS Hub-0.1.0.gpos-update.zip", bytes: readFileSync(packagePath) })]
      })
    });

    const result = await service.checkGithubLatest();

    expect(result.status).toBe("up_to_date");
    expect(result.latestVersion).toBe("0.1.0");

    fixture.close();
  });

  it("downloads, validates, backs up, and launches a GitHub update install", async () => {
    const fixture = createFixture();
    const launchInstaller = vi.fn();
    const packagePath = writePackage(fixture.root, "0.2.0");
    const service = createService(fixture, {
      launchInstaller,
      platform: "win32",
      githubFetch: createGithubFetch({
        releases: [releaseFixture({ tagName: "hub-v0.2.0", assetName: "Gaurav POS Hub-0.2.0.gpos-update.zip", bytes: readFileSync(packagePath) })]
      })
    });
    service.registerBaseline(writePackage(fixture.root, "0.1.0"));

    const result = await service.installGithubUpdate({
      tagName: "hub-v0.2.0",
      assetName: "Gaurav POS Hub-0.2.0.gpos-update.zip",
      expectedVersion: "0.2.0"
    });

    expect(existsSync(result.backup.path)).toBe(true);
    expect(launchInstaller).toHaveBeenCalledWith(expect.objectContaining({
      filePath: expect.stringMatching(/HubUpdate\.exe$/)
    }));
    expect(service.status().rollbackAvailable).toBe(true);

    fixture.close();
  });

  it("fails a bad GitHub package before creating a backup or launching installer", async () => {
    const fixture = createFixture();
    const launchInstaller = vi.fn();
    const service = createService(fixture, {
      launchInstaller,
      githubFetch: createGithubFetch({
        releases: [releaseFixture({ tagName: "hub-v0.2.0", assetName: "Gaurav POS Hub-0.2.0.gpos-update.zip", bytes: Buffer.from("bad zip") })]
      })
    });
    service.registerBaseline(writePackage(fixture.root, "0.1.0"));

    await expect(service.installGithubUpdate({
      tagName: "hub-v0.2.0",
      assetName: "Gaurav POS Hub-0.2.0.gpos-update.zip",
      expectedVersion: "0.2.0"
    })).rejects.toThrow("GitHub update package is invalid");

    expect(launchInstaller).not.toHaveBeenCalled();
    expect(existsSync(fixture.backupDir) ? readdirSync(fixture.backupDir) : []).toEqual([]);

    fixture.close();
  });
});

function createFixture() {
  const root = mkdtempSync(join(tmpdir(), "gpos-update-service-"));
  const databasePath = join(root, "hub.sqlite");
  const backupDir = join(root, "backups");
  const sqliteNativePath = join(root, "better_sqlite3.node");
  writeFileSync(sqliteNativePath, makePeNative());
  const database = new HubDatabase(databasePath);
  database.migrate();
  database.markAppSchemaVersion(currentDbSchemaVersion());
  database.seedDemoData();
  const backupService = new BackupService(database, databasePath, backupDir);
  const authService = new AuthService(database.orm);
  authService.seedAdminDevice("test-admin-token");
  const orderService = new OrderService(database.orm);
  return {
    root,
    database,
    databasePath,
    sqliteNativePath,
    backupDir,
    backupService,
    orderService,
    close: () => {
      database.close();
      rmSync(root, { recursive: true, force: true });
    }
  };
}

function createService(
  fixture: ReturnType<typeof createFixture>,
  overrides: Partial<ConstructorParameters<typeof AppUpdateService>[0]> = {}
) {
  return new AppUpdateService({
    database: fixture.database,
    backupService: fixture.backupService,
    updateDir: join(fixture.root, "updates"),
    appVersion: "0.1.0",
    dbSchemaVersion: currentDbSchemaVersion(),
    databasePath: fixture.databasePath,
    sqliteNativePath: fixture.sqliteNativePath,
    exitApp: () => undefined,
    ...overrides
  });
}

function createOnlineUpdater(input: { updateAvailable?: boolean; availableVersion?: string; metadata?: Record<string, unknown>; downloadedInstallerPath?: string } = {}): OnlineAppUpdater {
  const version = input.availableVersion ?? "0.2.0";
  return {
    checkForUpdates: vi.fn(async () => ({
      updateAvailable: input.updateAvailable ?? true,
      version
    })),
    readUpdateMetadata: vi.fn(async () => ({
      schemaVersion: 1,
      appId: "in.gaurav.pos.hub",
      productName: "Gaurav POS Hub",
      version,
      platform: "win32",
      arch: "x64",
      dbSchemaVersion: currentDbSchemaVersion(),
      minSourceDbSchemaVersion: 0,
      createdAt: new Date().toISOString(),
      ...(input.metadata ?? {})
    }) as OnlineUpdateMetadata),
    downloadUpdate: vi.fn(async () => ({
      filePath: input.downloadedInstallerPath ?? join(tmpdir(), `Gaurav POS Hub Setup ${version}.exe`),
      args: ["--updated", "/S", "--force-run"]
    })),
  };
}

function writePackage(root: string, version: string, patch: PartialDeep<Record<string, unknown>> = {}) {
  const sqliteBytes = makePeNative();
  const installerBytes = makeInstallerBytes(sqliteBytes);
  const manifest = mergeManifest(
    {
      schemaVersion: 1,
      appId: "in.gaurav.pos.hub",
      productName: "Gaurav POS Hub",
      version,
      platform: "win32",
      arch: "x64",
      electronVersion: "38.8.6",
      dbSchemaVersion: currentDbSchemaVersion(),
      minSourceDbSchemaVersion: 0,
      createdAt: new Date().toISOString(),
      installer: {
        fileName: `Gaurav POS Hub Setup ${version}.exe`,
        sha256: sha256(installerBytes),
        sizeBytes: installerBytes.length
      },
      sqliteNative: {
        fileName: PACKAGED_SQLITE_NATIVE_PATH,
        sha256: sha256(sqliteBytes),
        sizeBytes: sqliteBytes.length,
        format: "pe32plus-x64"
      }
    },
    patch
  ) as UpdatePackageManifest;
  const zip = new AdmZip();
  zip.addFile("gpos-update.json", Buffer.from(JSON.stringify(manifest), "utf8"));
  zip.addFile(manifest.installer.fileName, installerBytes);
  zip.addFile(manifest.sqliteNative.fileName, sqliteBytes);
  const packagePath = join(root, `Gaurav POS Hub ${version}.gpos-update.zip`);
  zip.writeZip(packagePath);
  return packagePath;
}

function writeInstaller(root: string, version: string) {
  const installerPath = join(root, `Gaurav POS Hub Setup ${version}.exe`);
  writeFileSync(installerPath, makeInstallerBytes(makePeNative()));
  return installerPath;
}

function makePeNative() {
  const bytes = Buffer.alloc(128);
  bytes.write("MZ", 0, "ascii");
  bytes.writeUInt32LE(0x40, 0x3c);
  bytes.write("PE\0\0", 0x40, "ascii");
  bytes.writeUInt16LE(0x8664, 0x44);
  bytes.writeUInt16LE(0x20b, 0x58);
  return bytes;
}

function makeInstallerBytes(sqliteBytes: Buffer) {
  const installer = new AdmZip();
  installer.addFile("resources/app.asar.unpacked/node_modules/better-sqlite3/build/Release/better_sqlite3.node", sqliteBytes);
  return Buffer.concat([Buffer.from("MZ".padEnd(1024, "\0"), "binary"), installer.toBuffer()]);
}

type PartialDeep<T> = {
  [K in keyof T]?: T[K] extends object ? PartialDeep<Record<string, unknown>> : unknown;
};

function mergeManifest<T extends Record<string, unknown>>(base: T, patch: PartialDeep<Record<string, unknown>>): T {
  const merged = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      merged[key as keyof T] = mergeManifest((base[key] ?? {}) as Record<string, unknown>, value as PartialDeep<Record<string, unknown>>) as T[keyof T];
    } else if (value !== undefined) {
      merged[key as keyof T] = value as T[keyof T];
    }
  }
  return merged;
}

function releaseFixture(input: { tagName: string; assetName?: string; bytes?: Buffer; draft?: boolean; prerelease?: boolean }) {
  return {
    tag_name: input.tagName,
    name: input.tagName,
    html_url: `https://github.com/shubham909090/Open-POS/releases/tag/${input.tagName}`,
    published_at: "2026-05-20T00:00:00Z",
    body: "Release notes",
    draft: input.draft ?? false,
    prerelease: input.prerelease ?? false,
    assets: input.assetName
      ? [
          {
            name: input.assetName,
            size: input.bytes?.length ?? 0,
            browser_download_url: `https://downloads.example/${input.assetName}`,
            __bytes: input.bytes
          }
        ]
      : []
  };
}

function createGithubFetch(input: { releases: ReturnType<typeof releaseFixture>[] }) {
  return vi.fn(async (url: string) => {
    if (url.includes("api.github.com")) return jsonResponse(input.releases);
    const asset = input.releases.flatMap((release) => release.assets).find((candidate) => url.endsWith(candidate.name));
    if (!asset) return { ok: false, status: 404, statusText: "Not Found", json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
    const bytes = asset.__bytes ?? Buffer.alloc(0);
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({}),
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    };
  });
}

function jsonResponse(value: unknown) {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    json: async () => value,
    arrayBuffer: async () => new ArrayBuffer(0)
  };
}

function decodePowerShellCommands(script: string): string[] {
  return [...script.matchAll(/-EncodedCommand\s+([A-Za-z0-9+/=]+)/g)].map((match) => Buffer.from(match[1] ?? "", "base64").toString("utf16le"));
}
