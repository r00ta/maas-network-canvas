import { createContext, memo, useContext } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import type { Model } from "./model";
import type { TopoNode } from "./types";
import { KIND_META } from "./defaults";

export const ModelContext = createContext<Model | null>(null);

function TopoNodeView({ id, data, selected }: NodeProps<TopoNode>) {
  const m = useContext(ModelContext);
  const issues = m?.issues.filter((i) => i.nodeId === id) ?? [];
  const errs = issues.filter((i) => i.level === "error").length;
  const warns = issues.length - errs;
  const meta = KIND_META[data.kind];
  const rackName = (rid?: string) => (rid ? m?.get.rack.get(rid)?.d.name : undefined);

  let title = "", lines: string[] = [];
  const badges: { text: string; cls: string }[] = [];
  switch (data.kind) {
    case "rack": {
      title = data.name || "(unnamed)";
      const n = m?.get.rack.get(id)?.vlanIds.length ?? 0;
      lines = [n ? `serves ${n} VLAN${n > 1 ? "s" : ""}` : "not serving any VLAN"];
      break;
    }
    case "switch":
      title = data.name || "(unnamed)";
      lines = [data.model || "switch"];
      break;
    case "fabric": {
      title = data.name || "(unnamed)";
      const n = m?.get.fabric.get(id)?.vlanIds.length ?? 0;
      lines = [`${n} VLAN${n === 1 ? "" : "s"}`];
      break;
    }
    case "space": {
      title = data.name || "(unnamed)";
      const n = m?.get.space.get(id)?.vlanIds.length ?? 0;
      lines = [`${n} VLAN${n === 1 ? "" : "s"}`];
      break;
    }
    case "vlan": {
      const v = m?.get.vlan.get(id);
      title = `VID ${data.vid}${data.name ? ` · ${data.name}` : ""}`;
      const sp = v?.spaceId ? m?.get.space.get(v.spaceId)?.d.name : undefined;
      lines = [`MTU ${data.mtu}${sp ? ` · space ${sp}` : ""}`];
      if (data.dhcp) badges.push({ text: `DHCP ${[rackName(v?.primary), rackName(v?.secondary)].filter(Boolean).join(" + ") || "no rack"}`, cls: "b-dhcp" });
      if (v?.relayTo) {
        const t = m?.get.vlan.get(v.relayTo);
        badges.push({ text: `relay → VID ${t?.d.vid}`, cls: "b-relay" });
      }
      if (data.vid === 0) badges.push({ text: "untagged", cls: "b-muted" });
      break;
    }
    case "subnet": {
      title = data.cidr || "(no CIDR)";
      lines = [data.name || "", data.gateway ? `gw ${data.gateway}` : "no gateway"].filter(Boolean);
      const dyn = data.ranges.filter((r) => r.type === "dynamic").length;
      const res = data.ranges.length - dyn;
      if (dyn) badges.push({ text: `${dyn} dynamic`, cls: "b-dhcp" });
      if (res) badges.push({ text: `${res} reserved`, cls: "b-muted" });
      break;
    }
  }

  return (
    <div className={`tnode k-${data.kind}${selected ? " sel" : ""}${errs ? " has-err" : ""}`}>
      <Handle type="target" position={Position.Top} />
      <div className="tnode-head">
        <span className="tag">{meta.tag}</span>
        {errs > 0 && <span className="cnt err" title={`${errs} error(s)`}>{errs}</span>}
        {warns > 0 && <span className="cnt warn" title={`${warns} warning(s)`}>{warns}</span>}
      </div>
      <div className="tnode-title">{title}</div>
      {lines.map((l, i) => <div key={i} className="tnode-line">{l}</div>)}
      {badges.length > 0 && (
        <div className="badges">{badges.map((b, i) => <span key={i} className={`badge ${b.cls}`}>{b.text}</span>)}</div>
      )}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

export const nodeTypes = { topo: memo(TopoNodeView) };
