import type { Endpoint, PrintRoute } from "../../../printing/printer-map.js";

export function address(e: Endpoint) {
  return e.host ? e.host + (e.port ? ":" + e.port : "") : e.queue ? "PC printer" : "Unknown address";
}

export function health(e?: Endpoint, route?: PrintRoute) {
  const result = (tone: "good" | "warn" | "bad" | "idle", label: string, detail: string) => ({ tone, label, detail });
  if (!e) return result("idle", "Unassigned", "Select a printer below or drop one onto this route.");
  if (e.missing) return result("bad", "Queue missing", "This PC no longer lists the saved printer. Choose its replacement.");
  if (route?.changed) return result("bad", "Identity changed", "A different device may be using this address. Check the printer’s network slip before sending any tickets.");
  if (route?.suggestion) return result("warn", "Address moved", "A previously seen printer appears at another address. Check the match before reconnecting.");
  const q = e.queue;
  if (!q && (e.port === 515 || e.port === 631)) return result("bad", "Check protocol", "This is usually an LPD or IPP port. Choose the printer’s RAW connection or a PC driver.");
  if (e.reachable === false) return result("bad", "No response", "Check the IP on the network slip against this route. Check power, Ethernet and the link light if the address matches.");
  const warning = /offline|error|paper|paused|jam|unavailable/i.test(q?.status ?? "");
  if (q?.jobs) return result("warn", q.jobs + " queued", warning && q.polling && e.reachable
    ? "The port answers but Windows reports a problem. Try a dedicated driver queue without status polling. Old jobs may still print."
    : "Windows is holding jobs. Check again before retrying to avoid duplicates.");
  if (warning) return e.reachable
    ? result("warn", "Check status", "The port answered and the queue is empty. Windows status can be stale. Confirm with a test before changing anything.")
    : result("warn", "Driver warning", "Check the Windows queue and the printer’s status lights.");
  if (e.reachable) return result("good", "Reachable", "The print port answered. A test slip confirms paper output. For blank slips, check the thermal side of the roll.");
  return result("idle", q ? "Installed" : "Unchecked", q ? "Windows lists this queue. Paper output has not been verified." : "A local RAW port could not be verified.");
}
