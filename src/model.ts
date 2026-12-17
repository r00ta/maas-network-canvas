import { inCidr, isIPv6, isIPv6Cidr, overlaps, parseCidr, parseIPv4, type Cidr } from "./ip";
import type {
  EdgeKind, FabricData, Kind, RackData, SpaceData, SubnetData, SwitchData, TopoEdge, TopoNode, VlanData,
} from "./types";

const RULES: Record<string, EdgeKind> = {
  "switch>fabric": "carries",
  "fabric>vlan": "contains",
  "vlan>subnet": "hosts",
  "space>vlan": "space",
  "rack>vlan": "dhcp",
  "rack>switch": "uplink",
  "vlan>vlan": "relay",
};

/** Which relationship two node kinds form, and whether the drag direction must be flipped. */
export function connectionKind(a: Kind, b: Kind): { kind: EdgeKind; swap: boolean } | null {
  if (RULES[`${a}>${b}`]) return { kind: RULES[`${a}>${b}`], swap: false };
  if (RULES[`${b}>${a}`]) return { kind: RULES[`${b}>${a}`], swap: true };
  return null;
}

export const EDGE_LABEL: Record<EdgeKind, string> = {
  carries: "carries",
  contains: "",
  hosts: "",
  space: "space",
  dhcp: "DHCP",
  uplink: "uplink",
  relay: "DHCP relay",
};

export type Issue = { level: "error" | "warning"; nodeId: string; message: string };

export type RackM = { id: string; d: RackData; vlanIds: string[] };
export type SwitchM = { id: string; d: SwitchData; fabricIds: string[]; rackIds: string[] };
export type FabricM = { id: string; d: FabricData; vlanIds: string[]; switchIds: string[] };
export type SpaceM = { id: string; d: SpaceData; vlanIds: string[] };
export type VlanM = {
  id: string;
  d: VlanData;
  fabricId?: string;
  spaceId?: string;
  rackIds: string[];
  primary?: string;
  secondary?: string;
  relayTo?: string;
  relayedFrom: string[];
  subnetIds: string[];
};
export type SubnetM = { id: string; d: SubnetData; vlanId?: string; cidr: Cidr | null; v6: boolean };

export type Model = {
  racks: RackM[];
  switches: SwitchM[];
  fabrics: FabricM[];
  spaces: SpaceM[];
  vlans: VlanM[];
  subnets: SubnetM[];
  issues: Issue[];
  get: {
    rack: Map<string, RackM>; fabric: Map<string, FabricM>; space: Map<string, SpaceM>;
    vlan: Map<string, VlanM>; subnet: Map<string, SubnetM>; switch: Map<string, SwitchM>;
  };
};

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9-]*$/;

export function buildModel(nodes: TopoNode[], edges: TopoEdge[]): Model {
  const issues: Issue[] = [];
  const err = (nodeId: string, message: string) => issues.push({ level: "error", nodeId, message });
  const warn = (nodeId: string, message: string) => issues.push({ level: "warning", nodeId, message });

  const rack = new Map<string, RackM>();
  const sw = new Map<string, SwitchM>();
  const fabric = new Map<string, FabricM>();
  const space = new Map<string, SpaceM>();
  const vlan = new Map<string, VlanM>();
  const subnet = new Map<string, SubnetM>();
  const vlanFabrics = new Map<string, string[]>();
  const vlanSpaces = new Map<string, string[]>();
  const vlanRelays = new Map<string, string[]>();
  const subnetVlans = new Map<string, string[]>();

  for (const n of nodes) {
    const d = n.data;
    switch (d.kind) {
      case "rack": rack.set(n.id, { id: n.id, d, vlanIds: [] }); break;
      case "switch": sw.set(n.id, { id: n.id, d, fabricIds: [], rackIds: [] }); break;
      case "fabric": fabric.set(n.id, { id: n.id, d, vlanIds: [], switchIds: [] }); break;
      case "space": space.set(n.id, { id: n.id, d, vlanIds: [] }); break;
      case "vlan":
        vlan.set(n.id, { id: n.id, d, rackIds: [], relayedFrom: [], subnetIds: [] });
        vlanFabrics.set(n.id, []); vlanSpaces.set(n.id, []); vlanRelays.set(n.id, []);
        break;
      case "subnet":
        subnet.set(n.id, { id: n.id, d, cidr: parseCidr(d.cidr), v6: isIPv6Cidr(d.cidr) });
        subnetVlans.set(n.id, []);
        break;
    }
  }

  for (const e of edges) {
    const s = e.source, t = e.target;
    switch (e.data?.kind) {
      case "carries":
        if (sw.has(s) && fabric.has(t)) { sw.get(s)!.fabricIds.push(t); fabric.get(t)!.switchIds.push(s); }
        break;
      case "contains":
        if (fabric.has(s) && vlan.has(t)) vlanFabrics.get(t)!.push(s);
        break;
      case "hosts":
        if (vlan.has(s) && subnet.has(t)) subnetVlans.get(t)!.push(s);
        break;
      case "space":
        if (space.has(s) && vlan.has(t)) vlanSpaces.get(t)!.push(s);
        break;
      case "dhcp":
        if (rack.has(s) && vlan.has(t)) { vlan.get(t)!.rackIds.push(s); rack.get(s)!.vlanIds.push(t); }
        break;
      case "uplink":
        if (rack.has(s) && sw.has(t)) sw.get(t)!.rackIds.push(s);
        break;
      case "relay":
        if (vlan.has(s) && vlan.has(t) && s !== t) vlanRelays.get(s)!.push(t);
        break;
    }
  }

  // --- VLAN wiring
  for (const v of vlan.values()) {
    const fs = vlanFabrics.get(v.id)!;
    if (fs.length === 0) err(v.id, "VLAN is not attached to a fabric. Connect a fabric to it.");
    if (fs.length > 1) err(v.id, "VLAN is attached to more than one fabric. A VLAN belongs to exactly one fabric.");
    v.fabricId = fs[0];
    if (v.fabricId) fabric.get(v.fabricId)!.vlanIds.push(v.id);

    const ss = vlanSpaces.get(v.id)!;
    if (ss.length > 1) err(v.id, "VLAN is in more than one space. MAAS allows one space per VLAN.");
    v.spaceId = ss[0];
    if (v.spaceId) space.get(v.spaceId)!.vlanIds.push(v.id);

    const rs = vlanRelays.get(v.id)!;
    if (rs.length > 1) err(v.id, "VLAN relays DHCP to more than one VLAN. Only one relay target is allowed.");
    v.relayTo = rs[0];
    if (v.relayTo) vlan.get(v.relayTo)!.relayedFrom.push(v.id);

    v.primary = v.rackIds.includes(v.d.primaryRack) ? v.d.primaryRack : v.rackIds[0];
    v.secondary =
      v.d.secondaryRack && v.d.secondaryRack !== v.primary && v.rackIds.includes(v.d.secondaryRack)
        ? v.d.secondaryRack
        : v.rackIds.find((r) => r !== v.primary);
  }

  for (const s of subnet.values()) {
    const vs = subnetVlans.get(s.id)!;
    if (vs.length === 0) err(s.id, "Subnet is not on a VLAN. Connect a VLAN to it.");
    if (vs.length > 1) err(s.id, "Subnet is attached to more than one VLAN.");
    s.vlanId = vs[0];
    if (s.vlanId) vlan.get(s.vlanId)!.subnetIds.push(s.id);
  }

  // --- Names
  const checkNames = <T extends { id: string; d: { name: string } }>(items: T[], what: string) => {
    const seen = new Map<string, string>();
    for (const it of items) {
      const nm = it.d.name.trim();
      if (!nm) { err(it.id, `${what} needs a name.`); continue; }
      if (!NAME_RE.test(nm)) warn(it.id, `"${nm}" has characters MAAS may reject. Use letters, digits and dashes.`);
      if (seen.has(nm.toLowerCase())) err(it.id, `Another ${what.toLowerCase()} is already named "${nm}".`);
      seen.set(nm.toLowerCase(), it.id);
    }
  };
  checkNames([...fabric.values()], "Fabric");
  checkNames([...space.values()], "Space");
  checkNames([...rack.values()], "Rack controller");

  for (const f of fabric.values()) {
    if (f.vlanIds.length === 0) warn(f.id, "Fabric has no VLANs yet. MAAS will still create its untagged VLAN 0.");
    const vids = new Map<number, string>();
    for (const vid of f.vlanIds) {
      const v = vlan.get(vid)!;
      if (vids.has(v.d.vid)) err(v.id, `VID ${v.d.vid} is used twice on fabric "${f.d.name}".`);
      vids.set(v.d.vid, v.id);
    }
  }

  // --- VLAN rules
  const dynamicRanges = (v: VlanM) =>
    v.subnetIds.flatMap((sid) => subnet.get(sid)!.d.ranges.filter((r) => r.type === "dynamic"));

  for (const v of vlan.values()) {
    const { vid, mtu } = v.d;
    if (!Number.isInteger(vid) || vid < 0 || vid > 4094) err(v.id, `VID ${vid} is out of range (0-4094).`);
    if (!Number.isInteger(mtu) || mtu < 552 || mtu > 65535) err(v.id, `MTU ${mtu} is out of range (552-65535).`);
    if (v.subnetIds.length === 0) warn(v.id, "VLAN has no subnets.");

    if (v.d.dhcp) {
      if (!v.primary) err(v.id, "MAAS DHCP is on but no rack controller serves this VLAN. Connect a rack controller.");
      if (dynamicRanges(v).length === 0) err(v.id, "MAAS DHCP needs a dynamic IP range on one of this VLAN's subnets.");
      if (v.relayTo) err(v.id, "A VLAN that relays DHCP must have MAAS DHCP turned off.");
    } else if (v.rackIds.length > 0 && v.relayedFrom.length === 0) {
      warn(v.id, "Rack controller is connected but MAAS DHCP is off, so it will not serve DHCP here.");
    }
    if (v.rackIds.length > 2) warn(v.id, "More than two rack controllers connected. Only primary and secondary are used.");

    if (v.relayTo) {
      const t = vlan.get(v.relayTo)!;
      if (!t.d.dhcp) err(v.id, `Relay target VLAN ${t.d.vid} ("${t.d.name}") does not have MAAS DHCP on.`);
      if (t.relayTo) err(v.id, "Relay target itself relays. MAAS does not chain DHCP relays.");
      if (dynamicRanges(v).length === 0) err(v.id, "A relayed VLAN needs a dynamic IP range on its own subnet.");
    }
  }

  // --- Subnet rules
  const subs = [...subnet.values()];
  for (const s of subs) {
    const d = s.d;
    if (s.v6) {
      if (d.gateway && !isIPv6(d.gateway)) err(s.id, "Gateway is not a valid IPv6 address.");
      continue;
    }
    if (!s.cidr) { err(s.id, `"${d.cidr}" is not a valid network CIDR (e.g. 10.0.0.0/24, host bits zero).`); continue; }
    const c = s.cidr;
    if (d.gateway) {
      const g = parseIPv4(d.gateway);
      if (g === null) err(s.id, `Gateway "${d.gateway}" is not a valid IPv4 address.`);
      else if (!inCidr(g, c) || g === c.first || g === c.last) err(s.id, `Gateway ${d.gateway} is not a usable address in ${d.cidr}.`);
      else if (d.ranges.some((r) => { const a = parseIPv4(r.start), b = parseIPv4(r.end); return a !== null && b !== null && g >= a && g <= b && r.type === "dynamic"; }))
        err(s.id, `Gateway ${d.gateway} sits inside a dynamic range.`);
    } else warn(s.id, "No gateway set. Machines on this subnet will have no default route.");
    for (const dns of d.dns.split(/[\s,]+/).filter(Boolean)) {
      if (parseIPv4(dns) === null && !isIPv6(dns)) err(s.id, `DNS server "${dns}" is not an IP address.`);
    }
    const parsed: { a: number; b: number; r: (typeof d.ranges)[number] }[] = [];
    for (const r of d.ranges) {
      const a = parseIPv4(r.start), b = parseIPv4(r.end);
      if (a === null || b === null) { err(s.id, `Range ${r.start || "?"}-${r.end || "?"} has an invalid address.`); continue; }
      if (a > b) err(s.id, `Range ${r.start}-${r.end} starts after it ends.`);
      if (!inCidr(a, c) || !inCidr(b, c) || a === c.first || b === c.last) err(s.id, `Range ${r.start}-${r.end} falls outside the usable part of ${d.cidr}.`);
      for (const p of parsed) if (a <= p.b && p.a <= b) err(s.id, `Ranges ${p.r.start}-${p.r.end} and ${r.start}-${r.end} overlap.`);
      parsed.push({ a, b, r });
    }
  }
  for (let i = 0; i < subs.length; i++)
    for (let j = i + 1; j < subs.length; j++) {
      const a = subs[i], b = subs[j];
      if (a.cidr && b.cidr && overlaps(a.cidr, b.cidr)) {
        err(b.id, `${b.d.cidr} overlaps ${a.d.cidr}.`);
        err(a.id, `${a.d.cidr} overlaps ${b.d.cidr}.`);
      } else if (a.d.cidr.trim() && a.d.cidr.trim() === b.d.cidr.trim()) err(b.id, `Duplicate subnet ${b.d.cidr}.`);
    }

  for (const s of sw.values())
    if (s.fabricIds.length === 0) warn(s.id, "Switch does not carry any fabric. Connect it to a fabric.");
  for (const r of rack.values())
    if (r.vlanIds.length === 0) warn(r.id, "Rack controller does not serve any VLAN. Connect it to a VLAN for DHCP.");

  return {
    racks: [...rack.values()], switches: [...sw.values()], fabrics: [...fabric.values()],
    spaces: [...space.values()], vlans: [...vlan.values()], subnets: subs, issues,
    get: { rack, fabric, space, vlan, subnet, switch: sw },
  };
}

/** A VLAN/subnet is exportable when its parent chain is complete. */
export const vlanExportable = (m: Model, v: VlanM) => !!v.fabricId;
export const subnetExportable = (m: Model, s: SubnetM) =>
  !!s.vlanId && vlanExportable(m, m.get.vlan.get(s.vlanId)!) && (!!s.cidr || s.v6);
