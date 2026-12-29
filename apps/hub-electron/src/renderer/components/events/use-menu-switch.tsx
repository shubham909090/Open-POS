import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { hubApi } from "../../hub-api.js";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import { ConfirmationDialog } from "../ui/confirmation-dialog.js";

type EventRef = { id: string; name: string };

/** Starting and stopping an event, with the one question asked before every screen changes menu. */
export function useMenuSwitch(setNotice: NoticeSetter) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<{ action: "start" | "stop"; event: EventRef } | null>(null);
  const change = useMutation({
    mutationFn: (eventId: string | null) => hubApi.switchMenuEvent(eventId),
    onSuccess: async ({ activeMenuEvent }) => {
      await Promise.all(
        [["bootstrap"], ["menu-events"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      // The strip on every page already announces a start.
      if (!activeMenuEvent) setNotice({ tone: "good", text: "Event mode is off. The normal menu is back." });
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
    onSettled: () => setAsking(null),
  });
  const starting = asking?.action === "start";
  const name = asking?.event.name ?? "";
  return {
    start: (event: EventRef) => setAsking({ action: "start", event }),
    stop: (event: EventRef) => setAsking({ action: "stop", event }),
    dialog: (
      <ConfirmationDialog
        open={Boolean(asking)}
        title={starting ? `Start ${name}?` : `Stop ${name}?`}
        message={starting
          ? `The Hub and every connected phone switch to the ${name} menu now. Items already on open tables stay on their bills.`
          : "The Hub and every connected phone go back to the normal menu now. Items already on open tables stay on their bills."}
        confirmLabel={starting ? "Start event" : "Stop event"}
        busy={change.isPending}
        onCancel={() => setAsking(null)}
        onConfirm={() => { if (asking) change.mutate(starting ? asking.event.id : null); }}
      />
    ),
  };
}
