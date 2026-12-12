import { useRef, type Dispatch, type SetStateAction } from "react";

import type { HubClient, KdsTicket } from "../lib/hub-client";
import type { ConnectionState } from "../lib/mobile-types";

type UseKitchenActionsInput = {
  client: HubClient;
  connection: ConnectionState;
  kitchenUnitId: string;
  setKitchenUnitId: Dispatch<SetStateAction<string>>;
  setKdsTickets: Dispatch<SetStateAction<KdsTicket[]>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setSending: Dispatch<SetStateAction<boolean>>;
  setMessage: Dispatch<SetStateAction<string>>;
  chimeForNewKdsTickets: (unitId: string, nextTickets: KdsTicket[]) => void;
};

export function useKitchenActions({
  client,
  connection,
  kitchenUnitId,
  setKitchenUnitId,
  setKdsTickets,
  setLoading,
  setSending,
  setMessage,
  chimeForNewKdsTickets,
}: UseKitchenActionsInput) {
  const request = useRef(0);
  const updating = useRef(false);
  const currentClient = useRef(client);
  currentClient.current = client;

  async function selectKitchenUnit(unitId: string) {
    if (updating.current) return;
    const id = ++request.current;
    if (unitId !== kitchenUnitId) setKdsTickets([]);
    setKitchenUnitId(unitId);
    if (connection !== "online") return;
    try {
      setLoading(true);
      const tickets = await client.kds(unitId);
      if (id !== request.current || currentClient.current !== client) return;
      chimeForNewKdsTickets(unitId, tickets);
      setKdsTickets(tickets);
      setMessage("Kitchen tickets refreshed.");
    } catch (error) {
      if (id === request.current && currentClient.current === client) {
        setMessage(error instanceof Error ? error.message : "Could not load kitchen tickets.");
      }
    } finally {
      if (id === request.current) setLoading(false);
    }
  }

  async function changeKotStatus(kotId: string, status: "preparing" | "ready" | "served") {
    if (updating.current) return;
    if (!kitchenUnitId) {
      setMessage("Choose a kitchen counter first.");
      return;
    }
    updating.current = true;
    try {
      setSending(true);
      await client.updateKotStatus(kotId, status);
      if (currentClient.current !== client) return;
      try {
        const tickets = await client.kds(kitchenUnitId);
        if (currentClient.current !== client) return;
        setKdsTickets(tickets);
        setMessage(status === "ready" ? "Ticket marked ready. Captain has been notified." : `Ticket marked ${status}.`);
      } catch {
        if (currentClient.current === client) setMessage(`Ticket marked ${status}. Refresh the kitchen screen.`);
      }
    } catch (error) {
      if (currentClient.current === client) setMessage(error instanceof Error ? error.message : "Could not update kitchen ticket.");
    } finally {
      updating.current = false;
      setSending(false);
    }
  }

  return { selectKitchenUnit, changeKotStatus };
}
