import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { hubApi, type Bootstrap, type MenuEvent } from "../../hub-api.js";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import { AlcoholItemsPanel } from "../alcohol/alcohol-items-panel.js";
import { DishesCard } from "../setup/dishes-card.js";
import { SettingsPageContext } from "../setup/setup-card.js";
import { Badge } from "../ui/badge.js";
import { Button } from "../ui/button.js";
import { Notice } from "../ui/notice.js";
import { Segmented } from "../ui/segmented.js";

/** One event's menu, edited with the same tools as the normal menu. */
export function EventMenuEditor({
  event,
  bootstrap,
  onBack,
  onStart,
  setNotice,
  requestManagerApproval,
}: {
  event: MenuEvent;
  bootstrap: Bootstrap;
  onBack: () => void;
  onStart: () => void;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
}) {
  const [tab, setTab] = useState<"dishes" | "drinks">("dishes");
  return (
    <div className="events-page">
      <header className="event-editor-head">
        <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft size={16} aria-hidden /> Events</Button>
        <h2 title={event.name}>{event.name}</h2>
        {event.active ? <Badge variant="accent">On now</Badge> : (
          <Button type="button" variant="accent" disabled={!event.dish_count && !event.drink_count} onClick={onStart}>Start event</Button>
        )}
      </header>
      <Segmented
        value={tab}
        onChange={setTab}
        className="event-tabs"
        options={[
          { value: "dishes", label: `Dishes (${event.dish_count})` },
          { value: "drinks", label: `Alcohol (${event.drink_count})` },
        ]}
      />
      {tab === "dishes" ? (
        <section className="panel">
          <SettingsPageContext.Provider value>
            <DishesCard bootstrap={bootstrap} eventId={event.id} setNotice={setNotice} requestManagerApproval={requestManagerApproval} />
          </SettingsPageContext.Provider>
        </section>
      ) : (
        <EventDrinks eventId={event.id} bootstrap={bootstrap} setNotice={setNotice} requestManagerApproval={requestManagerApproval} />
      )}
    </div>
  );
}

function EventDrinks({ eventId, bootstrap, setNotice, requestManagerApproval }: {
  eventId: string;
  bootstrap: Bootstrap;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
}) {
  const queryClient = useQueryClient();
  const drinks = useQuery({ queryKey: ["alcohol", eventId], queryFn: () => hubApi.alcohol(eventId) });
  if (drinks.isPending) return <p role="status" className="soft-note">Loading alcohol…</p>;
  if (!drinks.data) {
    return (
      <Notice variant="error">
        <span className="flex-1">{messageOf(drinks.error)}</span>
        <Button type="button" size="sm" variant="secondary" disabled={drinks.isFetching} onClick={() => void drinks.refetch()}>Retry</Button>
      </Notice>
    );
  }
  return (
    <div className="alcohol-board">
      <AlcoholItemsPanel
        bootstrap={bootstrap}
        catalog={drinks.data}
        eventId={eventId}
        invalidate={async () => {
          await Promise.all(
            [["alcohol"], ["bootstrap"], ["menu-events"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
          );
        }}
        setNotice={setNotice}
        requestManagerApproval={requestManagerApproval}
      />
    </div>
  );
}
