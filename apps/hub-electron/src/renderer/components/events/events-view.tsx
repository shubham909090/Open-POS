import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PartyPopper, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { hubApi, type Bootstrap, type MenuEvent } from "../../hub-api.js";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import { Button } from "../ui/button.js";
import { EmptyState } from "../ui/empty-state.js";
import { Notice } from "../ui/notice.js";
import { NewEventDialog, RenameEventDialog } from "./event-dialogs.js";
import { EventMenuEditor } from "./event-menu-editor.js";
import { useMenuSwitch } from "./use-menu-switch.js";
import "./events.css";

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

export function EventsView({ bootstrap, setNotice, requestManagerApproval }: {
  bootstrap: Bootstrap;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
}) {
  const queryClient = useQueryClient();
  const events = useQuery({ queryKey: ["menu-events"], queryFn: hubApi.menuEvents });
  const menuSwitch = useMenuSwitch(setNotice);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<MenuEvent | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const refresh = () => Promise.all(
    [["menu-events"], ["bootstrap"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
  const editing = events.data?.find((event) => event.id === editingId);

  async function deleteEvent(event: MenuEvent) {
    const approval = await requestManagerApproval({
      title: `Delete ${event.name}`,
      message: "This removes the event and its menu. Bills and reports from the event stay as they are.",
      defaultReason: "Delete event",
      confirmLabel: "Delete event",
      danger: true,
    }).catch(() => null);
    if (!approval) return;
    setDeletingId(event.id);
    try {
      await hubApi.deleteMenuEvent(event.id, { ...approval, approvedBy: "manager" });
      await refresh();
      setNotice({ tone: "good", text: `${event.name} deleted.` });
    } catch (error) {
      setNotice({ tone: "bad", text: messageOf(error) });
    } finally {
      setDeletingId(null);
    }
  }

  if (editing) {
    return (
      <>
        <EventMenuEditor
          key={editing.id}
          event={editing}
          bootstrap={bootstrap}
          onBack={() => setEditingId(null)}
          onStart={() => menuSwitch.start(editing)}
          setNotice={setNotice}
          requestManagerApproval={requestManagerApproval}
        />
        {menuSwitch.dialog}
      </>
    );
  }

  return (
    <div className="events-page">
      <div className="events-intro">
        <p>Each event has its own menu. Start one and every order screen uses it until you stop it. Sales still go into the normal reports.</p>
        <Button type="button" onClick={() => setCreating(true)}><Plus size={16} aria-hidden /> New event</Button>
      </div>
      {events.isPending ? <p role="status" className="soft-note">Loading events…</p> : null}
      {events.error ? (
        <Notice variant="error">
          <span className="flex-1">{messageOf(events.error)}</span>
          <Button type="button" size="sm" variant="secondary" disabled={events.isFetching} onClick={() => void events.refetch()}>Retry</Button>
        </Notice>
      ) : null}
      {events.data ? (
        <section className="panel" aria-label="Events">
          {events.data.length ? (
            <div className="record-rows event-rows">
              {events.data.map((event) => {
                const empty = !event.dish_count && !event.drink_count;
                return (
                  <article key={event.id} className={`record-row${event.active ? " event-on" : ""}`} aria-label={event.name}>
                    <div className="record-row-main">
                      <strong>{event.name}</strong>
                      {event.active ? <span className="record-status active">On now</span> : null}
                      <span className="record-detail">
                        {empty ? "Menu is empty" : [
                          event.dish_count ? count(event.dish_count, "dish", "dishes") : "",
                          event.drink_count ? count(event.drink_count, "alcohol item", "alcohol items") : "",
                        ].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                    <div className="row-actions">
                      <Button type="button" variant="secondary" onClick={() => setEditingId(event.id)}>Edit menu</Button>
                      {event.active ? (
                        <Button type="button" variant="secondary" onClick={() => menuSwitch.stop(event)}>Stop</Button>
                      ) : (
                        <Button type="button" variant="accent" disabled={empty} title={empty ? "Add items to its menu first" : undefined} onClick={() => menuSwitch.start(event)}>Start</Button>
                      )}
                      <button type="button" className="record-action icon-only" aria-label={`Rename ${event.name}`} title="Rename" onClick={() => setRenaming(event)}>
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="record-action danger icon-only"
                        aria-label={`Delete ${event.name}`}
                        title={event.active ? "Stop the event before deleting it" : "Delete"}
                        disabled={event.active || deletingId === event.id}
                        onClick={() => void deleteEvent(event)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={<PartyPopper size={26} />}
              title="No events yet"
              description="Create one for a party, a festival night or a catering day."
            />
          )}
        </section>
      ) : null}
      {creating ? (
        <NewEventDialog
          events={events.data ?? []}
          onClose={() => setCreating(false)}
          onCreated={async (id) => {
            await refresh();
            setCreating(false);
            setEditingId(id);
          }}
        />
      ) : null}
      {renaming ? (
        <RenameEventDialog
          event={renaming}
          onClose={() => setRenaming(null)}
          onRenamed={async () => {
            await refresh();
            setRenaming(null);
          }}
        />
      ) : null}
      {menuSwitch.dialog}
    </div>
  );
}
