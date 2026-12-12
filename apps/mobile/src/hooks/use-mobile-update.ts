import { useCallback, useEffect, useRef, useState } from "react";
import { cachedMobileApkUri, checkMobileUpdate, downloadMobileApk, installedMobileVersion, mobileUpdatesSupported, openMobileInstaller, openMobileInstallPermission } from "../lib/mobile-update-service";
import { forgetMobileUpdate, pendingMobileUpdate, rememberMobileUpdate } from "../lib/mobile-update-attempt";
import type { MobileUpdate } from "../lib/mobile-update-release";

export type MobileUpdateStatus = "idle" | "checking" | "up_to_date" | "available" | "downloading" | "verifying"
  | "ready" | "installing" | "opening_settings" | "pending_restart" | "interrupted" | "installed" | "error";

export function useMobileUpdate() {
  const [status, setStatus] = useState<MobileUpdateStatus>("idle");
  const [available, setAvailable] = useState<MobileUpdate | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [launchNotice, setLaunchNotice] = useState("");
  const dismissLaunchNotice = useCallback(() => setLaunchNotice(""), []);
  const active = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const cached = useRef<string | null>(null);
  const cacheVerified = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    if (mobileUpdatesSupported) {
      void pendingMobileUpdate().then(attempt => {
        if (disposed || !attempt || active.current) return;
        const installed = installedMobileVersion.versionCode >= attempt.versionCode;
        if (installed) {
          setLaunchNotice(`Updated to version ${installedMobileVersion.versionName}.`);
          void forgetMobileUpdate();
        } else if (!attempt.notified) {
          setLaunchNotice(`Still on version ${installedMobileVersion.versionName}. Resume in Settings → App update.`);
          void rememberMobileUpdate(attempt, true);
        }
        setStatus(current => current === "idle" ? (installed ? "installed" : "interrupted") : current);
      });
    }
    return () => { disposed = true; mounted.current = false; active.current?.abort(); };
  }, []);

  const cancel = useCallback(() => {
    active.current?.abort();
    if (mounted.current) { setStatus(cached.current ? "ready" : available ? "available" : "idle"); setProgress(0); setError(""); }
  }, [available]);

  const check = useCallback(async () => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setStatus("checking");
    setLaunchNotice("");
    setError("");
    try {
      const [result, attempt] = await Promise.all([checkMobileUpdate(controller.signal), pendingMobileUpdate()]);
      if (!mounted.current || controller.signal.aborted) return;
      const sameRelease = result && attempt && result.versionCode === attempt.versionCode && result.sha256 === attempt.sha256;
      cached.current = sameRelease ? cachedMobileApkUri(result) : null;
      cacheVerified.current = false;
      if (attempt && !sameRelease) void forgetMobileUpdate();
      setAvailable(result);
      setStatus(cached.current ? "ready" : result ? "available" : "up_to_date");
    } catch (failure) {
      if (mounted.current && !controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : "Could not check for updates.");
        setStatus("error");
      }
    } finally { if (active.current === controller) active.current = null; }
  }, []);

  const downloadAndInstall = useCallback(async () => {
    if (!available || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    let installerRequested = false;
    try {
      if (!cached.current) {
        setProgress(0);
        setStatus("downloading");
        cached.current = await downloadMobileApk(available, controller.signal,
          value => { if (mounted.current && !controller.signal.aborted) setProgress(value); },
          () => { if (mounted.current && !controller.signal.aborted) setStatus("verifying"); });
      }
      if (!mounted.current || controller.signal.aborted) return;
      setStatus("verifying");
      const outcome = await openMobileInstaller(available, cached.current, controller.signal, async () => {
        if (!mounted.current || controller.signal.aborted) return;
        installerRequested = true;
        cacheVerified.current = true;
        setStatus("installing");
        await rememberMobileUpdate(available);
      });
      if (!mounted.current || controller.signal.aborted) return;
      if (outcome === "accepted") {
        setStatus("pending_restart");
      } else {
        const reason = outcome === "cancelled" ? "Android didn’t confirm installation." : "Android couldn’t install this update.";
        setError(`${reason} Version ${installedMobileVersion.versionName} is still running.`);
        setStatus("error");
      }
    } catch (failure) {
      if (mounted.current && !controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : "Could not open the Android installer.");
        setStatus("error");
        // A missing or damaged cached file must be downloaded again on retry.
        if (!installerRequested) { cached.current = null; cacheVerified.current = false; void forgetMobileUpdate(); }
      }
    } finally { if (active.current === controller) active.current = null; }
  }, [available]);

  const openInstallPermission = useCallback(async () => {
    if (active.current || !cached.current) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setStatus("opening_settings");
    try {
      await openMobileInstallPermission();
      if (mounted.current && !controller.signal.aborted) setStatus("ready");
    } catch (failure) {
      if (mounted.current && !controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : "Could not open Android settings.");
        setStatus("error");
      }
    } finally { if (active.current === controller) active.current = null; }
  }, []);

  return { status, available, availableVersion: available?.versionName ?? null, progress, error, launchNotice, dismissLaunchNotice,
    currentVersion: installedMobileVersion.versionName, supported: mobileUpdatesSupported,
    hasVerifiedDownload: cached.current !== null && cacheVerified.current, check, downloadAndInstall, retryInstall: downloadAndInstall, cancel, openInstallPermission };
}
