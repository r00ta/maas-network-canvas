import type { ReactNode } from "react";
import type { Model } from "./model";
import type { IpRange, NodeData, SubnetData, TopoNode, VlanData } from "./types";
import { uid } from "./types";
import { KIND_META } from "./defaults";
import { suggestLayout } from "./ip";

type Props = {
  node: TopoNode | null;
  model: Model;
  onChange: (id: string, patch: Partial<NodeData>) => void;
  onDelete: (id: string) => void;
  onSelect: (id: string) => void;
};

const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="field">
    <span className="flabel">{label}</span>
    {children}
    {hint && <span className="fhint">{hint}</span>}
  </label>
);

const Toggle = ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="toggle">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span>{label}</span>
  </label>
);

export function Inspector({ node, model, onChange, onDelete, onSelect }: Props) {
  if (!node) return <Overview model={model} onSelect={onSelect} />;
  const d = node.data;
  const set = (patch: Partial<NodeData>) => onChange(node.id, patch);
  const issues = model.issues.filter((i) => i.nodeId === node.id);
  const txt = (key: string, label: string, hint?: string, placeholder?: string) => (
    <Field label={label} hint={hint}>
      <input value={(d as Record<string, unknown>)[key] as string} placeholder={placeholder}
        onChange={(e) => set({ [key]: e.target.value } as Partial<NodeData>)} />
    </Field>
  );

  return (
    <div className="inspector">
      <div className="insp-head">
        <span className={`tag k-${d.kind}`}>{KIND_META[d.kind].tag}</span>
        <h2>{KIND_META[d.kind].label}</h2>
      </div>
      {issues.length > 0 && (
        <ul className="issues compact">
          {issues.map((i, k) => <li key={k} className={i.level}>{i.message}</li>)}
        </ul>
      )}

      {d.kind === "rack" && <>
        {txt("name", "Hostname", "Must match the rack controller's hostname in MAAS; the export looks up its system ID. Each DHCP-serving VLAN also needs an MAAS interface attached to that VLAN.")}
        {txt("description", "Notes")}
      </>}
      {d.kind === "switch" && <>
        {txt("name", "Name")}
        {txt("model", "Model", undefined, "e.g. Arista 7050X")}
        {txt("notes", "Notes")}
        <p className="note">MAAS does not model switches. They document which fabrics share physical gear and appear as comments in the export.</p>
      </>}
      {d.kind === "fabric" && <>{txt("name", "Name")}{txt("description", "Description")}</>}
      {d.kind === "space" && <>{txt("name", "Name")}{txt("description", "Description")}</>}
      {d.kind === "vlan" && <VlanForm d={d} id={node.id} model={model} set={set} />}
      {d.kind === "subnet" && <SubnetForm d={d} set={set} />}

      <Connections id={node.id} model={model} onSelect={onSelect} />
      <button className="btn danger full" onClick={() => onDelete(node.id)}>Delete {KIND_META[d.kind].label.toLowerCase()}</button>
    </div>
  );
}

function VlanForm({ d, id, model, set }: { d: VlanData; id: string; model: Model; set: (p: Partial<VlanData>) => void }) {
  const v = model.get.vlan.get(id)!;
  const racks = v.rackIds.map((r) => model.get.rack.get(r)!);
  const relay = v.relayTo ? model.get.vlan.get(v.relayTo) : undefined;
  return <>
    <div className="row2">
      <Field label="VID" hint={d.vid === 0 ? "0 = untagged" : undefined}>
        <input type="number" min={0} max={4094} value={d.vid} onChange={(e) => set({ vid: Number(e.target.value) })} />
      </Field>
      <Field label="MTU">
        <input type="number" value={d.mtu} onChange={(e) => set({ mtu: Number(e.target.value) })} />
      </Field>
    </div>
    <Field label="Name"><input value={d.name} onChange={(e) => set({ name: e.target.value })} /></Field>
    <Field label="Description"><input value={d.description} onChange={(e) => set({ description: e.target.value })} /></Field>
    <div className="section">DHCP</div>
    <Toggle label="MAAS provides DHCP on this VLAN" checked={d.dhcp} onChange={(dhcp) => set({ dhcp })} />
    {d.dhcp && (racks.length === 0 ? (
      <p className="note">Drag from a rack controller to this VLAN to choose who serves DHCP.</p>
    ) : <>
      <Field label="Primary rack">
        <select value={v.primary ?? ""} onChange={(e) => set({ primaryRack: e.target.value })}>
          {racks.map((r) => <option key={r.id} value={r.id}>{r.d.name}</option>)}
        </select>
      </Field>
      <Field label="Secondary rack (HA)">
        <select value={v.secondary ?? ""} onChange={(e) => set({ secondaryRack: e.target.value })}>
          <option value="">none</option>
          {racks.filter((r) => r.id !== v.primary).map((r) => <option key={r.id} value={r.id}>{r.d.name}</option>)}
        </select>
      </Field>
    </>)}
    <p className="note">
      {relay
        ? <>Relays DHCP to VID {relay.d.vid} ({relay.d.name}). Delete the relay edge to stop.</>
        : <>To relay DHCP, drag from this VLAN to the VLAN whose MAAS DHCP should answer.</>}
    </p>
  </>;
}

function SubnetForm({ d, set }: { d: SubnetData; set: (p: Partial<SubnetData>) => void }) {
  const setRange = (id: string, patch: Partial<IpRange>) =>
    set({ ranges: d.ranges.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const suggest = () => {
    const s = suggestLayout(d.cidr);
    if (!s) return;
    const ranges: IpRange[] = [];
    if (s.reserved) ranges.push({ id: uid("r"), type: "reserved", start: s.reserved[0], end: s.reserved[1], comment: "infrastructure" });
    if (s.dynamic) ranges.push({ id: uid("r"), type: "dynamic", start: s.dynamic[0], end: s.dynamic[1], comment: "MAAS DHCP pool" });
    set({ gateway: s.gateway, ranges });
  };
  return <>
    <Field label="CIDR"><input value={d.cidr} placeholder="10.0.0.0/24" onChange={(e) => set({ cidr: e.target.value })} /></Field>
    <Field label="Name" hint="Optional. MAAS defaults to the CIDR."><input value={d.name} onChange={(e) => set({ name: e.target.value })} /></Field>
    <Field label="Gateway IP"><input value={d.gateway} onChange={(e) => set({ gateway: e.target.value })} /></Field>
    <Field label="DNS servers" hint="Comma-separated"><input value={d.dns} onChange={(e) => set({ dns: e.target.value })} /></Field>
    <div className="toggles">
      <Toggle label="Managed allocation" checked={d.managed} onChange={(managed) => set({ managed })} />
      <Toggle label="Allow DNS resolution" checked={d.allowDns} onChange={(allowDns) => set({ allowDns })} />
      <Toggle label="Allow proxy" checked={d.allowProxy} onChange={(allowProxy) => set({ allowProxy })} />
    </div>
    <div className="section">
      IP ranges
      <span className="section-actions">
        <button className="btn tiny" onClick={suggest} title="Set gateway, a reserved block and a dynamic pool">Suggest</button>
        <button className="btn tiny" onClick={() => set({ ranges: [...d.ranges, { id: uid("r"), type: "dynamic", start: "", end: "", comment: "" }] })}>Add</button>
      </span>
    </div>
    {d.ranges.length === 0 && <p className="note">No ranges. A VLAN with MAAS DHCP needs a dynamic range.</p>}
    {d.ranges.map((r) => (
      <div className="range" key={r.id}>
        <div className="range-top">
          <select value={r.type} onChange={(e) => setRange(r.id, { type: e.target.value as IpRange["type"] })}>
            <option value="dynamic">dynamic</option>
            <option value="reserved">reserved</option>
          </select>
          <button className="btn tiny ghost" onClick={() => set({ ranges: d.ranges.filter((x) => x.id !== r.id) })} aria-label="Remove range">Remove</button>
        </div>
        <div className="row2">
          <input value={r.start} placeholder="start" onChange={(e) => setRange(r.id, { start: e.target.value })} />
          <input value={r.end} placeholder="end" onChange={(e) => setRange(r.id, { end: e.target.value })} />
        </div>
        <input value={r.comment} placeholder="comment" onChange={(e) => setRange(r.id, { comment: e.target.value })} />
      </div>
    ))}
  </>;
}

function Connections({ id, model, onSelect }: { id: string; model: Model; onSelect: (id: string) => void }) {
  const links: { id: string; text: string }[] = [];
  const v = model.get.vlan.get(id), s = model.get.subnet.get(id), f = model.get.fabric.get(id);
  const vlanText = (vid: string) => { const x = model.get.vlan.get(vid)!; return `VLAN ${x.d.vid} ${x.d.name}`; };
  if (v) {
    if (v.fabricId) links.push({ id: v.fabricId, text: `Fabric ${model.get.fabric.get(v.fabricId)!.d.name}` });
    if (v.spaceId) links.push({ id: v.spaceId, text: `Space ${model.get.space.get(v.spaceId)!.d.name}` });
    v.subnetIds.forEach((x) => links.push({ id: x, text: `Subnet ${model.get.subnet.get(x)!.d.cidr}` }));
    v.relayedFrom.forEach((x) => links.push({ id: x, text: `Relayed from ${vlanText(x)}` }));
  }
  if (s?.vlanId) links.push({ id: s.vlanId, text: vlanText(s.vlanId) });
  if (f) f.vlanIds.forEach((x) => links.push({ id: x, text: vlanText(x) }));
  const sp = model.get.space.get(id);
  if (sp) sp.vlanIds.forEach((x) => links.push({ id: x, text: vlanText(x) }));
  const r = model.get.rack.get(id);
  if (r) r.vlanIds.forEach((x) => links.push({ id: x, text: `DHCP on ${vlanText(x)}` }));
  if (!links.length) return null;
  return <>
    <div className="section">Connected to</div>
    <ul className="links">{links.map((l, i) => <li key={i}><button onClick={() => onSelect(l.id)}>{l.text}</button></li>)}</ul>
  </>;
}

function Overview({ model, onSelect }: { model: Model; onSelect: (id: string) => void }) {
  const errs = model.issues.filter((i) => i.level === "error");
  const warns = model.issues.filter((i) => i.level === "warning");
  const name = (id: string) => {
    const all = [model.get.rack, model.get.fabric, model.get.space, model.get.switch] as Map<string, { d: { name: string } }>[];
    for (const m of all) if (m.get(id)) return m.get(id)!.d.name;
    const v = model.get.vlan.get(id); if (v) return `VLAN ${v.d.vid}`;
    const s = model.get.subnet.get(id); if (s) return s.d.cidr;
    return "";
  };
  const stats: [string, number][] = [
    ["Racks", model.racks.length], ["Switches", model.switches.length], ["Fabrics", model.fabrics.length],
    ["Spaces", model.spaces.length], ["VLANs", model.vlans.length], ["Subnets", model.subnets.length],
  ];
  return (
    <div className="inspector">
      <div className="insp-head"><h2>Design</h2></div>
      <div className="stats">{stats.map(([k, n]) => <div key={k}><b>{n}</b><span>{k}</span></div>)}</div>
      <div className="section">Validation</div>
      {model.issues.length === 0 ? (
        <p className="ok">No problems found. The export is ready to run.</p>
      ) : (
        <ul className="issues">
          {[...errs, ...warns].map((i, k) => (
            <li key={k} className={i.level}>
              <button onClick={() => onSelect(i.nodeId)}><b>{name(i.nodeId)}</b> {i.message}</button>
            </li>
          ))}
        </ul>
      )}
      <div className="section">How to connect</div>
      <ul className="help">
        <li>Switch to fabric: the switch carries that fabric</li>
        <li>Fabric to VLAN, VLAN to subnet: containment</li>
        <li>Space to VLAN: puts the VLAN in the space</li>
        <li>Rack to VLAN: selects a DHCP server; its MAAS interface must already be on the VLAN</li>
        <li>VLAN to VLAN: DHCP relay, drawn from the relayed VLAN to the serving one</li>
        <li>Select an edge or node and press Delete to remove it</li>
      </ul>
    </div>
  );
}
