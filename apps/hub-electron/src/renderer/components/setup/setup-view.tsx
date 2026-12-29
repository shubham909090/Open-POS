import { DeliveryChannels } from "./delivery-channels.js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext, useEffect, useState } from "react";
import { hubApi, type Bootstrap } from "../../hub-api.js";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { DevicePairingCard } from "./device-pairing-card.js";
import { BusinessDayCard } from "./setup-business-day-card.js";
import {
  DishesCard,
  FloorsTablesCard,
  KitchensCountersCard,
} from "./setup-catalog-cards.js";
import { HubConnectionCard } from "./hub-connection-card.js";
import { KdsOperationsCard } from "./kds-operations-card.js";
import { PrinterSetupCard } from "./printer-setup-card.js";
import { PaymentQrPanel } from "./payment-qr-panel.js";
import { RestaurantBrandingPanel } from "./restaurant-branding-panel.js";
import { SettingsWorkspace } from "./settings-workspace.js";
import { setupSections } from "./settings-sections.js";
import { SettingsPageActiveContext } from "./setup-card.js";

export function SetupView({
  bootstrap,
  setNotice,
  requestManagerApproval,
}: {
  bootstrap: Bootstrap;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
}) {
  const queryClient = useQueryClient();
  const [floorName, setFloorName] = useState("");
  const [tableName, setTableName] = useState("");
  const [unitName, setUnitName] = useState("");
  const [tableFloorId, setTableFloorId] = useState("");
  const activeFloors = bootstrap.floors.filter((floor) => floor.active);
  const firstFloorId = activeFloors[0]?.id ?? "";
  useEffect(() => {
    if (
      !tableFloorId ||
      !bootstrap.floors.some(
        (floor) => floor.id === tableFloorId && floor.active,
      )
    ) {
      setTableFloorId(firstFloorId);
    }
  }, [bootstrap.floors, firstFloorId, tableFloorId]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  const createFloor = useMutation({
    mutationFn: () => hubApi.createFloor(floorName),
    onSuccess: async () => {
      setFloorName("");
      await invalidate();
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });
  const createTable = useMutation({
    mutationFn: () =>
      hubApi.createTable(tableFloorId || firstFloorId, tableName),
    onSuccess: async () => {
      setTableName("");
      await invalidate();
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });
  const createUnit = useMutation({
    mutationFn: () => hubApi.createUnit(unitName),
    onSuccess: async () => {
      setUnitName("");
      await invalidate();
    },
    onError: (error) => setNotice({ tone: "bad", text: messageOf(error) }),
  });

  return (
    <SettingsWorkspace
      title="Settings"
      storageKey="hub-settings-section"
      sections={setupSections}
      renderSection={(section) => (
        <>
          {section === "general" ? (
            <>
              <RestaurantBrandingPanel
                masterPinConfigured={Boolean(bootstrap.setup?.masterPinConfigured)}
                requestManagerApproval={requestManagerApproval}
                setNotice={setNotice}
              />
              <BusinessDayCard bootstrap={bootstrap} />

              <KdsOperationsCard bootstrap={bootstrap} setNotice={setNotice} />
            </>
          ) : null}
          {section === "delivery" ? <DeliveryChannels /> : null}
          {section === "cloud" ? (
            <HubConnectionCard
              bootstrap={bootstrap}
              setNotice={setNotice}
              requestManagerApproval={requestManagerApproval}
              onSaved={invalidate}
            />
          ) : null}

          {section === "printers" ? (
            <PrinterSetupCard
              bootstrap={bootstrap}
              setNotice={setNotice}
              requestManagerApproval={requestManagerApproval}
              onChanged={invalidate}
            />
          ) : null}

          {section === "payment" ? (
            <PaymentQrPanel
              masterPinConfigured={Boolean(
                bootstrap.setup?.masterPinConfigured,
              )}
              requestManagerApproval={requestManagerApproval}
              setNotice={setNotice}
            />
          ) : null}

          {section === "floor-plan" ? (
            <FloorsTablesCard
              bootstrap={bootstrap}
              activeFloors={activeFloors}
              firstFloorId={firstFloorId}
              floorName={floorName}
              setFloorName={setFloorName}
              tableName={tableName}
              setTableName={setTableName}
              tableFloorId={tableFloorId}
              setTableFloorId={setTableFloorId}
              createFloorPending={createFloor.isPending}
              createTablePending={createTable.isPending}
              onCreateFloor={() => createFloor.mutate()}
              onCreateTable={() => createTable.mutate()}
              invalidate={invalidate}
              setNotice={setNotice}
            />
          ) : null}

          {section === "stations" ? (
            <KitchensCountersCard
              bootstrap={bootstrap}
              unitName={unitName}
              setUnitName={setUnitName}
              createUnitPending={createUnit.isPending}
              onCreateUnit={() => createUnit.mutate()}
              invalidate={invalidate}
              setNotice={setNotice}
            />
          ) : null}

          {section === "menu" ? (
            <DishesCard
              bootstrap={bootstrap}
              setNotice={setNotice}
              requestManagerApproval={requestManagerApproval}
            />
          ) : null}

          {section === "devices" ? (
            <DeviceSettings
              setNotice={setNotice}
              requestManagerApproval={requestManagerApproval}
              invalidate={invalidate}
            />
          ) : null}
        </>
      )}
    />
  );
}

function DeviceSettings({
  setNotice,
  requestManagerApproval,
  invalidate,
}: {
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
  invalidate: () => Promise<void>;
}) {
  const active = useContext(SettingsPageActiveContext);
  const query = useQuery({
    queryKey: ["devices"],
    queryFn: hubApi.devices,
    enabled: active,
    refetchInterval: active ? 15_000 : false,
  });
  if (query.isPending) return <p role="status" className="soft-note">Loading devices…</p>;
  return (
    <>
      <DevicePairingCard
        devices={query.data ?? []}
        loading={query.isFetching}
        loadFailed={query.isError}
        onRefresh={() => void query.refetch()}
        setNotice={setNotice}
        requestManagerApproval={requestManagerApproval}
        onChanged={async () => {
          await query.refetch();
          await invalidate();
        }}
      />
      {query.isError ? (
        <p role="alert" className="warning-text">
          {messageOf(query.error)}{" "}
          <button
            type="button"
            className="secondary-button"
            onClick={() => void query.refetch()}
          >
            Retry
          </button>
        </p>
      ) : null}
    </>
  );
}
