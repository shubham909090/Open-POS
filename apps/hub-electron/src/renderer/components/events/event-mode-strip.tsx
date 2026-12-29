import { PartyPopper } from "lucide-react";
import type { NoticeSetter } from "../../lib/format.js";
import { useMenuSwitch } from "./use-menu-switch.js";
import "./events.css";

/** Stays on top of every Hub page while an event's menu is in use. */
export function EventModeStrip({ event, setNotice }: { event: { id: string; name: string }; setNotice: NoticeSetter }) {
  const menuSwitch = useMenuSwitch(setNotice);
  return (
    <div className="event-strip" role="status" aria-label={`Event mode is on: ${event.name}`}>
      <PartyPopper size={16} aria-hidden />
      <span className="event-strip-mode">Event mode is on</span>
      <strong title={event.name}>{event.name}</strong>
      <button type="button" onClick={() => menuSwitch.stop(event)}>Stop event</button>
      {menuSwitch.dialog}
    </div>
  );
}
