import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { basename, dirname, join } from "node:path";
import { Buffer } from "node:buffer";

export const STARTED_VERSION_FILE = "started-version";
export const UPDATE_FAILURE_FILE = "last-update-error.json";

export interface UpdateLaunchPlan {
  filePath: string;
  args: string[];
  handoff?: {
    readyPath: string;
    decisionPath: string;
    acceptedPath: string;
    startupLogPath: string;
  };
}

export interface WindowsHandoffScriptInput {
  scriptPath: string;
  waitMessage: string;
  afterWaitMilliseconds: number;
  afterWaitLines: string[];
  pauseMessage?: string;
  copyShortcut?: boolean;
}

export function writeWindowsInstallerHandoff(input: {
  attemptDir: string;
  logPath: string;
  installer: UpdateLaunchPlan;
  appExecutablePath: string;
  parentPid: number;
  expectedVersion?: string;
}): UpdateLaunchPlan {
  const { attemptDir, installer } = input;
  // The installer receives only fixed switches. Paths travel as individual
  // arguments directly to CreateProcess, never as shell command text.
  if (installer.args.some(arg => !/^[a-zA-Z0-9_./-]+$/.test(arg))) throw new Error("Invalid installer switch");
  mkdirSync(attemptDir, { recursive: true });
  const filePath = join(attemptDir, "HubUpdate.exe");
  if (process.platform === "win32") {
    const source = process.resourcesPath && !process.defaultApp
      ? join(process.resourcesPath, "HubUpdate.exe")
      : join(import.meta.dirname, "../../build/HubUpdate.exe");
    copyFileSync(source, filePath);
  }
  return {
    filePath,
    args: [input.logPath, String(input.parentPid), input.appExecutablePath, input.expectedVersion ?? "-", installer.filePath, ...installer.args],
    handoff: {
      readyPath: join(attemptDir, "ready"), decisionPath: join(attemptDir, "decision"),
      acceptedPath: join(attemptDir, "accepted"), startupLogPath: join(attemptDir, "startup.log")
    }
  };
}

export function writeWindowsHandoffScript(input: WindowsHandoffScriptInput): string {
  const script = [
    "@echo off",
    "setlocal",
    `set "GPOS_PARENT_PID=${process.pid}"`,
    `echo ${input.waitMessage}`,
    powershellCommand(`Wait-Process -Id $env:GPOS_PARENT_PID -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds ${input.afterWaitMilliseconds}`),
    ...input.afterWaitLines,
    ...(input.pauseMessage ? [`echo ${input.pauseMessage}`, "pause"] : ["exit /b 0"])
  ].join("\r\n");

  mkdirSync(dirname(input.scriptPath), { recursive: true });
  writeFileSync(input.scriptPath, script);
  if (input.copyShortcut) writeWindowsShortcutCopy(input.scriptPath);
  return input.scriptPath;
}

export function startProcessCommand(plan: UpdateLaunchPlan): string {
  const args = plan.args.length > 0 ? ` -ArgumentList @(${plan.args.map(psQuote).join(",")})` : "";
  return `Start-Process -FilePath ${psQuote(plan.filePath)}${args}`;
}

export function powershellCommand(command: string): string {
  const encodedCommand = Buffer.from(command, "utf16le").toString("base64");
  return `powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodedCommand}`;
}

export function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function writeWindowsShortcutCopy(scriptPath: string): void {
  if (platform() !== "win32") return;
  const targets = [
    join(homedir(), "Desktop", basename(scriptPath)),
    join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs", basename(scriptPath))
  ];
  for (const target of targets) {
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(scriptPath, target);
  }
}
