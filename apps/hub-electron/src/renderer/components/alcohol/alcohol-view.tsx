import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { hubApi, type Bootstrap } from "../../hub-api.js";
import { type NoticeSetter, messageOf } from "../../lib/format.js";
import type { ManagerApprovalRequest } from "../../hooks/use-manager-approval.js";
import { NormalMenuNote } from "../events/normal-menu-note.js";
import { Notice } from "../ui/notice.js";
import { Segmented } from "../ui/segmented.js";
import { AlcoholItemsPanel } from "./alcohol-items-panel.js";
import { AlcoholStoragePanel } from "./alcohol-storage-panel.js";

export function AlcoholView({
  bootstrap,
  setNotice,
  requestManagerApproval,
}: {
  bootstrap: Bootstrap;
  setNotice: NoticeSetter;
  requestManagerApproval: ManagerApprovalRequest;
}) {
  const queryClient = useQueryClient();
  const alcohol = useQuery({ queryKey: ["alcohol", "normal"], queryFn: () => hubApi.alcohol(null) });
  const [tab, setTab] = useState<"items" | "storage">("items");
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["alcohol"] });
    await queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  };

  return (
    <div className="alcohol-board">
      <Segmented
        value={tab}
        onChange={setTab}
        className="alcohol-tabs"
        options={[
          { value: "items", label: "Items" },
          { value: "storage", label: "Storage" },
        ]}
      />
      {tab === "items" ? <NormalMenuNote bootstrap={bootstrap} /> : null}
      {alcohol.isLoading ? (
        <div className="alcohol-loading" role="status">Loading items and stock…</div>
      ) : null}
      {alcohol.error ? (
        <Notice variant="error" className="alcohol-error"><span>{messageOf(alcohol.error)}</span><button type="button" className="secondary-button compact" disabled={alcohol.isFetching} onClick={() => void alcohol.refetch()}>{alcohol.isFetching ? "Retrying…" : "Retry"}</button></Notice>
      ) : null}
      {alcohol.data && tab === "items" ? (
        <AlcoholItemsPanel
          bootstrap={bootstrap}
          catalog={alcohol.data}
          invalidate={invalidate}
          setNotice={setNotice}
          requestManagerApproval={requestManagerApproval}
        />
      ) : null}
      {alcohol.data && tab === "storage" ? (
        <AlcoholStoragePanel
          rows={alcohol.data.storage}
          invalidate={invalidate}
          setNotice={setNotice}
          requestManagerApproval={requestManagerApproval}
        />
      ) : null}
    </div>
  );
}
