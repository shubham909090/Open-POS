import { deliveryChannelSchema, deliveryProviderNames, deliveryProviders, formatPosDateTime,
  type DeliveryChannel, type DeliveryProvider, type DeliverySettings } from "@gaurav-pos/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Bike, Check, ChevronDown, Copy, KeyRound, Radio, Settings2 } from "lucide-react";
import { useContext, useState } from "react";
import { deliveryLimits } from "../../../config/delivery.js";
import { hubApi } from "../../hub-api.js";
import { messageOf } from "../../lib/format.js";
import { useHubStore } from "../../store.js";
import { Button } from "../ui/button.js";
import { Input } from "../ui/input.js";
import { Notice } from "../ui/notice.js";
import { SettingsPageActiveContext } from "./setup-card.js";
import "./delivery-channels.css";

const settingsKey = ["delivery-settings"] as const;

function ChannelEditor({ provider, settings }: { provider: DeliveryProvider; settings: DeliverySettings }) {
  const client = useQueryClient();
  const saved = settings.channels[provider];
  const [draft, setDraft] = useState<DeliveryChannel | null>(null);
  const title = deliveryProviderNames[provider];
  const available = saved.enabled && settings.webhookConfigured;
  const save = useMutation({
    mutationFn: (input: DeliveryChannel) => hubApi.setDeliveryChannel(provider, input),
    onSuccess: async (updated) => {
      client.setQueryData(settingsKey, updated);
      setDraft(null);
      await client.invalidateQueries({ queryKey: ["delivery-orders"] });
    }
  });
  const valid = deliveryChannelSchema.safeParse(draft);
  const changed = draft && (draft.enabled !== saved.enabled || draft.storeRef.trim() !== saved.storeRef);
  const state = available ? saved.lastReceivedAt ? "Enabled" : "Awaiting first order" : saved.enabled ? "Check setup" : "Manual only";
  return (
    <section className="channel-config" aria-label={title + " connection"} data-channel={provider}>
      <header>
        <div className="channel-identity">
          <h3>{title}</h3>
          <p>{saved.storeRef ? `Store · ${saved.storeRef}` : "No store linked"}</p>
        </div>
        <div className="channel-receipt">
          <strong data-enabled={available}>{state}</strong>
          {saved.lastReceivedAt && <p>Last order {formatPosDateTime(saved.lastReceivedAt)}</p>}
        </div>
        <Button type="button" variant="secondary" aria-expanded={!!draft} aria-label={`Configure ${title}`}
          disabled={save.isPending} onClick={() => {
            save.reset();
            setDraft(draft ? null : { storeRef: saved.storeRef, enabled: saved.enabled });
          }}>
          <Settings2 size={15} aria-hidden /> {draft ? "Close" : "Configure"}
        </Button>
      </header>
      {draft && <form aria-label={`${title} settings`} onSubmit={event => {
        event.preventDefault();
        if (valid.success && changed && !save.isPending) save.mutate(valid.data);
      }}>
        <Input autoFocus label="Store reference" placeholder="Enter the UrbanPiper store reference" maxLength={128}
          hint="Use the merchant reference assigned to this outlet." autoComplete="off" spellCheck={false}
          value={draft.storeRef} disabled={save.isPending}
          onChange={event => setDraft({ ...draft, storeRef: event.target.value })} />
        <label className="channel-toggle">
          <input type="checkbox" checked={draft.enabled} disabled={save.isPending || (!settings.webhookConfigured && !draft.enabled)}
            onChange={event => setDraft({ ...draft, enabled: event.target.checked })} />
          Receive {title} orders automatically
        </label>
        {!settings.webhookConfigured && <p>You can save the reference now. Add credentials to hub.env to enable automatic orders.</p>}
        {saved.enabled && (!draft.enabled || draft.storeRef.trim() !== saved.storeRef) &&
          <Notice variant="warning">This stops updates for the current store. Check open orders in the partner app before saving.</Notice>}
        {!valid.success && <p role="alert" className="field-error">{valid.error.issues[0]?.message}</p>}
        {save.error && <Notice variant="error">{messageOf(save.error)}</Notice>}
        <footer>
          <Button type="button" variant="ghost" disabled={save.isPending} onClick={() => { setDraft(null); save.reset(); }}>Cancel</Button>
          <Button type="submit" disabled={!valid.success || !changed || save.isPending}>{save.isPending ? "Saving…" : "Save channel"}</Button>
        </footer>
      </form>}
      {save.isSuccess && !draft && <p role="status" className="channel-saved"><Check size={14} aria-hidden /> {title} settings saved</p>}
    </section>
  );
}

function Endpoint({ label, path }: { label: string; path: string }) {
  const [status, setStatus] = useState("");
  return (
    <div className="channel-endpoint">
      <div><p>{label}</p><code>{path}</code></div>
      <Button type="button" variant="secondary" size="sm" aria-label={`Copy ${label} path`} onClick={async () => {
        try { await navigator.clipboard.writeText(path); setStatus("Copied"); }
        catch { setStatus("Select the path to copy it"); }
      }}>
        <Copy size={14} aria-hidden /><span aria-live="polite">{status || "Copy"}</span>
      </Button>
    </div>
  );
}

export function DeliveryChannels() {
  const active = useContext(SettingsPageActiveContext);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: settingsKey, queryFn: hubApi.deliverySettings, enabled: active, retry: false,
    staleTime: 0, refetchInterval: deliveryLimits.refreshMs
  });
  const acknowledge = useMutation({
    mutationFn: (id: string) => hubApi.acknowledgeDeliveryIssue(id),
    onSettled: async () => {
      await Promise.all([settingsKey, ["delivery-orders"]].map(queryKey => client.invalidateQueries({ queryKey })));
    }
  });
  const settings = query.data;
  if (query.isError) return <Notice variant="error">
    <span className="flex-1">{messageOf(query.error)}</span>
    <Button type="button" variant="secondary" disabled={query.isFetching} onClick={() => void query.refetch()}>Retry</Button>
  </Notice>;
  if (!settings) return <p role="status">Checking delivery channels…</p>;
  const enabled = deliveryProviders.filter(p => settings.webhookConfigured && settings.channels[p].enabled).length;
  return (
    <div className="delivery-connections">
      <div className="channel-overview">
        <Bike size={23} aria-hidden />
        <div>
          <strong>{enabled ? `${enabled} of 2 channels enabled` : "Manual tracking is ready"}</strong>
          <p>Track orders separately from tables and sales reports.</p>
        </div>
        <Button type="button" onClick={() => useHubStore.getState().setView("deliveries")}>
          Open delivery <ArrowRight size={15} aria-hidden />
        </Button>
      </div>
      {settings.issue && <Notice variant="warning">
        <span className="flex-1">
          <strong>Missed {settings.issue.kind === "order" ? "order" : "status update"} · {formatPosDateTime(settings.issue.at)}</strong>
          <br />{settings.issue.message} Compare orders in the partner apps before clearing this warning.
        </span>
        <Button type="button" variant="secondary" disabled={acknowledge.isPending}
          onClick={() => acknowledge.mutate(settings.issue!.id)}>Mark checked</Button>
      </Notice>}
      {settings.issue && acknowledge.error && <Notice variant="error">{messageOf(acknowledge.error)}</Notice>}
      {deliveryProviders.map(provider => <ChannelEditor key={provider} settings={settings} provider={provider} />)}
      <section className="channel-link" aria-label="UrbanPiper setup">
        <header><h3>UrbanPiper</h3><span>{settings.environment === "production" ? "Production" : "Test environment"}</span></header>
        <div className="channel-checks">
          <p><Radio size={16} aria-hidden />Order notifications<strong>{settings.webhookConfigured ? "Configured" : "Setup needed"}</strong></p>
          <p><KeyRound size={16} aria-hidden />Accept and mark ready<strong>{settings.actionsConfigured ? "Configured" : "Partner app only"}</strong></p>
        </div>
        <details>
          <summary>How to connect live orders <ChevronDown size={16} aria-hidden /></summary>
          <ol>
            <li>Ask UrbanPiper to approve order-only access for the restaurant’s Swiggy and Zomato listings. Confirm their certification requirements. This connector does not sync menus or stores.</li>
            <li>Start with test access. On this PC, add <code>HUB_URBANPIPER_BIZ_ID</code> and a random <code>HUB_URBANPIPER_WEBHOOK_SECRET</code> of at least 32 characters to <code>hub.env</code>. Restart Hub.</li>
            <li>Configure each channel above. Have your installer forward only the two POST paths below over public HTTPS. Register both with UrbanPiper using the custom header <code>X-Gaurav-Delivery-Key</code> set to the same secret.</li>
          </ol>
          <Endpoint label="Order placed" path="/integrations/urbanpiper/orders" />
          <Endpoint label="Status update" path="/integrations/urbanpiper/status" />
          <p>To accept orders and mark food ready, set <code>HUB_URBANPIPER_USERNAME</code> and <code>HUB_URBANPIPER_API_KEY</code>. Keep the partner apps open to check for missed orders.</p>
          <p>After certification, use your production credentials, set <code>HUB_URBANPIPER_ENVIRONMENT</code> to <code>production</code> and set <code>HUB_URBANPIPER_PRODUCTION_ORIGIN</code> to the approved HTTPS origin. Restart Hub and enable the channels again.</p>
        </details>
      </section>
    </div>
  );
}
