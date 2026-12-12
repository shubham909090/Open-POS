import * as Dialog from "@radix-ui/react-dialog";
import { Check, CloudDownload, DatabaseBackup, LoaderCircle, RefreshCw } from "lucide-react";
import type { OnlineUpdateState } from "../../hub-api-types.js";
import "../../styles/update-progress.css";

const stages = [
  { title: "Check for a release", icon: RefreshCw },
  { title: "Download update", icon: CloudDownload },
  { title: "Save a database backup", icon: DatabaseBackup },
  { title: "Start Windows setup", icon: RefreshCw },
];

/** Keep local service edits unavailable until the updater fails or exits. */
export function UpdateProgressOverlay({ open, online }: { open: boolean; online?: OnlineUpdateState }) {
  const status = online?.status;
  const stage = status === "installing" ? 3 : status === "downloaded" ? 2 :
    status === "downloading" || status === "available" ? 1 : 0;
  const percent = status === "downloading" ? online?.downloadPercent : null;
  return (
    <Dialog.Root open={open}>
      <Dialog.Portal>
        <Dialog.Overlay className="update-progress-backdrop" />
        <Dialog.Content
          className="update-progress-content"
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            requestAnimationFrame(() => {
              document.querySelector<HTMLButtonElement>("[data-update-trigger]:not(:disabled)")?.focus();
            });
          }}
        >
          <header>
            <Dialog.Title>Updating Hub…</Dialog.Title>
            {stage > 0 && online?.availableVersion ? <span>Version {online.availableVersion}</span> : null}
          </header>
          <ol aria-label="Update progress" aria-live="polite">
            {stages.map(({ title, icon }, index) => {
              const Icon = index < stage ? Check : index === stage ? LoaderCircle : icon;
              return (
                <li key={title} aria-current={index === stage ? "step" : undefined} className={index < stage ? "completed" : undefined}>
                  <Icon className={index === stage ? "update-progress-spinner" : undefined} size={17} aria-hidden />
                  <span>{title}</span>
                  {index === 1 && percent != null ? (
                    <>
                      <strong>{percent}%</strong>
                      <progress aria-label="Update download" max={100} value={percent} />
                    </>
                  ) : index < stage ? <span className="sr-only">Complete</span> : null}
                </li>
              );
            })}
          </ol>
          <Dialog.Description className="update-progress-copy">
            Keep this PC on. Hub will close for Windows setup, then reopen and check the installed version.
          </Dialog.Description>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
