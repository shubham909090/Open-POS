import type { Bootstrap } from "../../hub-api.js";
import { useHubStore } from "../../store.js";
import { Button } from "../ui/button.js";
import { Notice } from "../ui/notice.js";

/** While an event runs, says that this screen still edits the normal menu. */
export function NormalMenuNote({ bootstrap }: { bootstrap: Bootstrap }) {
  const setView = useHubStore((state) => state.setView);
  const event = bootstrap.activeMenuEvent;
  if (!event) return null;
  return (
    <Notice variant="warning">
      <span className="flex-1">This is the normal menu. <strong>{event.name}</strong> is in use right now.</span>
      <Button type="button" size="sm" variant="secondary" onClick={() => setView("events")}>Open events</Button>
    </Notice>
  );
}
