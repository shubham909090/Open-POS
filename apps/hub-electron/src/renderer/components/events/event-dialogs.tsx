import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { createMenuEventSchema, type CreateMenuEventInput } from "@gaurav-pos/shared";
import { hubApi, type MenuEvent } from "../../hub-api.js";
import { messageOf } from "../../lib/format.js";
import { Button } from "../ui/button.js";
import { Dialog } from "../ui/dialog.js";
import { Input } from "../ui/input.js";

const nameRule = createMenuEventSchema.shape.name;

export function NewEventDialog({ events, onClose, onCreated }: {
  events: MenuEvent[];
  onClose: () => void;
  onCreated: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [source, setSource] = useState("empty");
  const create = useMutation({
    mutationFn: () => {
      const copyFrom: CreateMenuEventInput["copyFrom"] =
        source === "empty" || source === "normal" ? { menu: source } : { menu: "event", eventId: source };
      return hubApi.createMenuEvent({ name, copyFrom });
    },
    onSuccess: ({ id }) => onCreated(id),
  });
  const valid = nameRule.safeParse(name).success;
  return (
    <Dialog open title="New event" busy={create.isPending} onOpenChange={(open) => { if (!open) onClose(); }}>
      <form
        className="grid gap-3"
        onSubmit={(submit) => {
          submit.preventDefault();
          if (valid && !create.isPending) create.mutate();
        }}
      >
        <Input
          label="Event name"
          value={name}
          onChange={(change) => setName(change.target.value)}
          placeholder="Navratri Dandiya Night"
          maxLength={nameRule.maxLength ?? undefined}
          autoComplete="off"
          data-autofocus
        />
        <label className="ui-field">
          Start with
          <select value={source} onChange={(change) => setSource(change.target.value)}>
            <option value="empty">An empty menu</option>
            <option value="normal">A copy of the normal menu</option>
            {events.length ? (
              <optgroup label="A copy of an event’s menu">
                {events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}
              </optgroup>
            ) : null}
          </select>
        </label>
        {create.error ? <p role="alert" className="ui-field-error">{messageOf(create.error)}</p> : null}
        <div className="decision-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={create.isPending}>Cancel</Button>
          <Button type="submit" variant="accent" disabled={!valid || create.isPending}>
            {create.isPending ? "Creating…" : "Create event"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function RenameEventDialog({ event, onClose, onRenamed }: {
  event: MenuEvent;
  onClose: () => void;
  onRenamed: () => Promise<void>;
}) {
  const [name, setName] = useState(event.name);
  const rename = useMutation({
    mutationFn: () => hubApi.renameMenuEvent(event.id, name),
    onSuccess: onRenamed,
  });
  const valid = nameRule.safeParse(name).success;
  return (
    <Dialog open title="Rename event" busy={rename.isPending} onOpenChange={(open) => { if (!open) onClose(); }}>
      <form
        className="grid gap-3"
        onSubmit={(submit) => {
          submit.preventDefault();
          if (valid && !rename.isPending) rename.mutate();
        }}
      >
        <Input
          label="Event name"
          value={name}
          onChange={(change) => setName(change.target.value)}
          maxLength={nameRule.maxLength ?? undefined}
          error={rename.error ? messageOf(rename.error) : undefined}
          autoComplete="off"
          data-autofocus
        />
        <div className="decision-actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={rename.isPending}>Cancel</Button>
          <Button type="submit" variant="accent" disabled={!valid || rename.isPending}>
            {rename.isPending ? "Saving…" : "Save name"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
