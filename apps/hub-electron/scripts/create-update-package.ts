import AdmZip from "adm-zip";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { currentDbSchemaVersion } from "../src/db/schema-version.js";
import { readAppMetadata } from "../src/app-metadata.js";
import { ONLINE_UPDATE_METADATA, PACKAGED_SQLITE_NATIVE_PATH, UPDATE_APP_ID, sha256, validateInstallerContainsSQLiteNative, validateWindowsX64NativeModule, type UpdatePackageManifest } from "../src/update/update-package.js";

if (process.platform !== "win32" || process.arch !== "x64") {
  throw new Error("Hub update packages must be built and verified on native Windows x64. Use the Windows Hub Update Smoke workflow.");
}

const root = process.cwd();
const releaseDir = join(root, "release");
const metadata = readAppMetadata();
if (metadata.appId !== UPDATE_APP_ID) throw new Error(`Unexpected appId ${metadata.appId}`);
const productName = metadata.productName;
const installerName = `${productName} Setup ${metadata.version}.exe`;
const installerPath = join(releaseDir, installerName);
const unpackedExePath = join(releaseDir, "win-unpacked", `${productName}.exe`);
const sqliteNativePath = join(
  releaseDir,
  "win-unpacked",
  "resources",
  "app.asar.unpacked",
  "node_modules",
  "better-sqlite3",
  "build",
  "Release",
  "better_sqlite3.node"
);
const packagePath = join(releaseDir, `${productName}-${metadata.version}.gpos-update.zip`);
const onlineMetadataPath = join(releaseDir, ONLINE_UPDATE_METADATA);

run("pnpm", ["build"]);
run("electron-builder", ["--win", "nsis", "--x64", "--publish", "never"]);

for (const path of [installerPath, unpackedExePath, sqliteNativePath, join(releaseDir, "win-unpacked", "resources", "HubUpdate.exe")]) {
  if (!existsSync(path)) throw new Error(`Required release file missing: ${path}`);
}

const sqliteBytes = readFileSync(sqliteNativePath);
validateWindowsX64NativeModule(sqliteBytes);

// pnpm's transitive optional dependencies can be omitted by packaging. Fail
// before Electron opens an error dialog if a required print binary is absent.
for (const packageName of [
  "@img/sharp-win32-x64",
  "@napi-rs/canvas-win32-x64-msvc"
]) {
  const directory = join(releaseDir, "win-unpacked", "resources", "app.asar.unpacked", "node_modules", packageName);
  if (!existsSync(directory)) throw new Error(`Packaged print dependency missing: ${packageName}`);
  const binaries = readdirSync(directory, { recursive: true }).filter((name) => name.endsWith(".node"));
  if (!binaries.length) throw new Error(`Packaged print binary missing: ${packageName}`);
  for (const name of binaries) validateWindowsX64NativeModule(readFileSync(join(directory, name)));
}
console.log("Checking packaged SQLite, payment QR decoding and text rasterization...");
const selfTest = spawnSync(unpackedExePath, ["--self-test-sqlite"], { stdio: "inherit", timeout: 60_000 });
if (selfTest.error || selfTest.status !== 0) throw new Error(`Packaged capability self-test failed: ${selfTest.error?.message ?? selfTest.status}`);

const installerBytes = readFileSync(installerPath);
const dbSchemaVersion = currentDbSchemaVersion();
validateInstallerContainsSQLiteNative(installerBytes, sha256(sqliteBytes));
const manifest: UpdatePackageManifest = {
  schemaVersion: 1,
  appId: UPDATE_APP_ID,
  productName,
  version: metadata.version,
  platform: "win32",
  arch: "x64",
  electronVersion: metadata.electronVersion,
  dbSchemaVersion,
  minSourceDbSchemaVersion: 0,
  createdAt: new Date().toISOString(),
  installer: {
    fileName: installerName,
    sha256: sha256(installerBytes),
    sizeBytes: statSync(installerPath).size
  },
  sqliteNative: {
    fileName: PACKAGED_SQLITE_NATIVE_PATH,
    sha256: sha256(sqliteBytes),
    sizeBytes: statSync(sqliteNativePath).size,
    format: "pe32plus-x64"
  }
};

const zip = new AdmZip();
zip.addFile("gpos-update.json", Buffer.from(JSON.stringify(manifest, null, 2), "utf8"));
zip.addFile(installerName, installerBytes);
zip.addFile(manifest.sqliteNative.fileName, sqliteBytes);
zip.writeZip(packagePath);
writeFileSync(onlineMetadataPath, JSON.stringify(toOnlineMetadata(manifest), null, 2));
console.log(`Created ${packagePath}`);
console.log(`Created ${onlineMetadataPath}`);

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed`);
}

function toOnlineMetadata(manifest: UpdatePackageManifest) {
  return {
    schemaVersion: manifest.schemaVersion,
    appId: manifest.appId,
    productName: manifest.productName,
    version: manifest.version,
    platform: manifest.platform,
    arch: manifest.arch,
    dbSchemaVersion: manifest.dbSchemaVersion,
    minSourceDbSchemaVersion: manifest.minSourceDbSchemaVersion,
    createdAt: manifest.createdAt
  };
}
