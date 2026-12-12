import { deliveryProviders, manualDeliverySchema, paymentLabels, type DeliveryOrder, type DeliveryProvider } from "@gaurav-pos/shared";
import { useMutation } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { hubApi } from "../../hub-api.js";
import { messageOf, rupeesToPaise } from "../../lib/format.js";
import { Button } from "../ui/button.js";
import { Dialog } from "../ui/dialog.js";
import { Input } from "../ui/input.js";
import { Notice } from "../ui/notice.js";
import { Textarea } from "../ui/textarea.js";
import { ChannelName } from "./delivery-ticket.js";

export function ManualDeliveryDialog({ initialProvider, onClose, onSaved }: {
  initialProvider: DeliveryProvider;
  onClose: () => void;
  onSaved: (order: DeliveryOrder) => void;
}) {
  const [rows, setRows] = useState([0]);
  const nextId = useRef(1);
  const [issue, setIssue] = useState("");
  const inFlight = useRef(false);
  const save = useMutation({
    mutationFn: hubApi.createDelivery,
    onSuccess: onSaved,
    onSettled: () => { inFlight.current = false; }
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const read = (key: string) => String(data.get(key) ?? "").trim();
    const invalid = (field: string, reason: string) => {
      setIssue(reason);
      const control = form.elements.namedItem(field);
      if (control instanceof HTMLElement) control.focus();
    };
    const minutes = read("minutes");
    const total = read("total");
    if (!read("reference")) return invalid("reference", "Enter the order reference from the partner app.");
    if (minutes && (!/^\d{1,4}$/.test(minutes) || Number(minutes) > 1440)) {
      return invalid("minutes", "Enter up to 1,440 whole minutes for pickup or leave it blank.");
    }
    for (const [index, id] of rows.entries()) {
      if (!read(`name-${id}`)) return invalid(`name-${id}`, `Enter a name for item ${index + 1}.`);
      if (!/^[1-9]\d{0,2}$/.test(read(`qty-${id}`))) return invalid(`qty-${id}`, `Enter a quantity from 1 to 999 for item ${index + 1}.`);
    }
    if (!/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(total)) {
      return invalid("total", "Enter the order total in rupees, with up to two decimal places.");
    }
    const result = manualDeliverySchema.safeParse({
      provider: read("provider"), reference: read("reference"), payment: read("payment"),
      customer: read("customer") || undefined, instructions: read("instructions") || undefined,
      pickupAt: minutes ? new Date(Date.now() + Number(minutes) * 60_000).toISOString() : undefined,
      totalPaise: rupeesToPaise(total),
      items: rows.map((id) => ({
        name: read(`name-${id}`), quantity: Number(read(`qty-${id}`)), note: read(`note-${id}`) || undefined
      })),
    });
    if (!result.success) {
      setIssue(result.error.issues[0]?.message ?? "Check the order details and try again.");
      return;
    }
    inFlight.current = true;
    save.mutate(result.data);
  }

  return (
    <Dialog open title="Add delivery order" busy={save.isPending} className="manual-delivery-dialog"
      description="Track an order from the partner app. Manual entries stay on this Hub and are excluded from sales reports."
      onOpenChange={(open) => { if (!open) onClose(); }}>
      <form className="manual-delivery" onSubmit={submit} noValidate onChange={() => {
        if (issue) setIssue("");
        if (save.isError) save.reset();
      }}>
        <fieldset disabled={save.isPending}>
          <fieldset className="manual-delivery-channel">
            <legend className="sr-only">Delivery partner</legend>
            {deliveryProviders.map((provider) => (
              <label key={provider}>
                <input type="radio" name="provider" value={provider} defaultChecked={provider === initialProvider} />
                <ChannelName provider={provider} />
              </label>
            ))}
          </fieldset>
          <div className="manual-delivery-fields">
            <Input required name="reference" label="Order reference" autoComplete="off" maxLength={80} data-autofocus />
            <Input name="customer" label="Customer" placeholder="Optional" maxLength={160} autoComplete="off" />
            <Input name="minutes" label="Pickup in minutes" placeholder="Optional" inputMode="numeric" />
          </div>
          <div className="manual-delivery-items">
            <div className="manual-delivery-line manual-delivery-labels" aria-hidden>
              <span>Item</span><span>Qty</span><span>Customisation</span>
            </div>
            {rows.map((id, index) => (
              <div key={id} className="manual-delivery-line">
                <Input name={`name-${id}`} required placeholder="Item name" aria-label={`Item ${index + 1}`} autoFocus={id > 0} maxLength={300} />
                <Input name={`qty-${id}`} required aria-label={`Item ${index + 1} quantity`} inputMode="numeric" defaultValue="1" />
                <Input name={`note-${id}`} placeholder="Optional" aria-label={`Item ${index + 1} customisation`} maxLength={1000} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove item ${index + 1}`} disabled={rows.length === 1}
                  onClick={() => { setRows(rows.filter((row) => row !== id)); setIssue(""); }}>
                  <X size={15} aria-hidden />
                </Button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" disabled={rows.length >= 200}
              onClick={() => setRows([...rows, nextId.current++])}><Plus size={15} aria-hidden /> Add item</Button>
          </div>
          <Textarea label="Order instructions" name="instructions" rows={2} placeholder="Optional" maxLength={1500} />
          <div className="manual-delivery-totals">
            <label>Payment
              <select name="payment" defaultValue="unknown">
                {Object.entries(paymentLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <Input name="total" label="Order total (₹)" placeholder="0.00" required inputMode="decimal" autoComplete="off" />
          </div>
        </fieldset>
        <footer>
          {(issue || save.error) && <Notice variant="error">{issue || messageOf(save.error)}</Notice>}
          <div>
            <Button type="button" variant="secondary" onClick={onClose} disabled={save.isPending}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save order"}</Button>
          </div>
        </footer>
      </form>
    </Dialog>
  );
}
