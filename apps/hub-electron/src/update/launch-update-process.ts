import { spawn } from "node:child_process";
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { updateHandoffTiming } from "../config/update-handoff.js";
import type { UpdateLaunchPlan } from "./windows-update-handoff.js";

export async function launchUpdateProcess(
  plan: UpdateLaunchPlan,
  cwd: string,
  timing = updateHandoffTiming
): Promise<void> {
  const { handoff } = plan;
  const log = (message: string) => {
    if (!handoff) return;
    try { appendFileSync(handoff.startupLogPath, `${new Date().toISOString()} ${message}\n`); }
    catch (error) { console.warn("Could not append update log", error); }
  };
  // Track the process that actually acknowledges shutdown, including its exit code.
  const child = spawn(plan.filePath, plan.args, {
    detached: true, stdio: "ignore", cwd, shell: false
  });
  let launchError: Error | undefined;
  const closed = new Promise<void>((resolve) => { child.once("close", () => resolve()); });
  child.on("error", (error) => { launchError = error; });
  try {
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    if (handoff) {
      log(`helper launched, PID ${child.pid}`);
      const waitForSignal = async (path: string, stage: string, timeoutMessage: string) => {
        const deadline = Date.now() + timing.startupTimeoutMs;
        while (!existsSync(path)) {
          if (launchError) throw launchError;
          if (child.exitCode !== null || child.signalCode !== null) {
            throw new Error(`Update helper exited before ${stage} (code ${child.exitCode}, signal ${child.signalCode}).`);
          }
          if (Date.now() >= deadline) throw new Error(timeoutMessage);
          await delay(timing.pollIntervalMs);
        }
      };
      await waitForSignal(handoff.readyPath, "becoming ready", "Update helper did not become ready in time.");
      writeFileSync(handoff.decisionPath, "go", { flag: "wx" });
      await waitForSignal(handoff.acceptedPath, "confirming shutdown", "Update helper did not confirm shutdown in time.");
      log("helper ready; shutdown authorized");
    }
    child.unref();
  } catch (error) {
    if (handoff) {
      // Keep cancellation on disk: even a delayed helper must never install later.
      try { writeFileSync(handoff.decisionPath, "cancel"); }
      catch (cancelError) { log(`Could not record cancellation: ${String(cancelError)}`); }
      log(String(error));
    }
    child.kill();
    await closed;
    throw new Error(`Could not start the update. Hub has been kept open. ${error instanceof Error ? error.message : String(error)}${handoff ? ` See ${handoff.startupLogPath}` : ""}`);
  }
}
