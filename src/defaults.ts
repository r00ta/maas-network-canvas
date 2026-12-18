import type { Kind, NodeData, TopoEdge, TopoNode, Settings } from "./types";
import { uid } from "./types";
import { connectionKind } from "./model";
import { parseCidr } from "./ip";

export const KIND_META: Record<Kind, { label: string; tag: string; hint: string }> = {
  rack: { label: "Rack controller", tag: "RACK", hint: "Serves DHCP/PXE on VLANs" },
  switch: { label: "Switch", tag: "SWITCH", hint: "Physical L2 device carrying fabrics" },
  fabric: { label: "Fabric", tag: "FABRIC", hint: "A set of interconnected VLANs" },
  space: { label: "Space", tag: "SPACE", hint: "Logical grouping of VLANs" },
  vlan: { label: "VLAN", tag: "VLAN", hint: "802.1Q segment within a fabric" },
  subnet: { label: "Subnet", tag: "SUBNET", hint: "CIDR, gateway, DNS, IP ranges" },
};

export function defaultData(kind: Kind, nodes: TopoNode[]): NodeData {
  const count = nodes.filter((n) => n.data.kind === kind).length + 1;
  const names = new Set(nodes.map((n) => (n.data as { name: string }).name));
  const nm = (p: string) => { let i = count; while (names.has(`${p}${i}`)) i++; return `${p}${i}`; };
  switch (kind) {
    case "rack": return { kind, name: nm("rack0"), description: "" };
    case "switch": return { kind, name: nm("switch-"), model: "", notes: "" };
    case "fabric": return { kind, name: nm("fabric-"), description: "" };
    case "space": return { kind, name: nm("space-"), description: "" };
    case "vlan": {
      const vids = new Set(nodes.flatMap((n) => (n.data.kind === "vlan" ? [n.data.vid] : [])));
      let vid = 100; while (vids.has(vid)) vid += 10;
      return { kind, name: `vlan${vid}`, vid, mtu: 1500, dhcp: false, primaryRack: "", secondaryRack: "", description: "" };
    }
    case "subnet": {
      const taken = new Set(nodes.flatMap((n) => {
        if (n.data.kind !== "subnet") return [];
        const c = parseCidr(n.data.cidr);
        return c ? [c.net >>> 8 & 0xffff] : [];
      }));
      let third = 1; while (taken.has((10 << 8) | third)) third++;
      return {
        kind, name: "", cidr: `10.10.${third}.0/24`, gateway: `10.10.${third}.1`, dns: "",
        managed: true, allowDns: true, allowProxy: true, ranges: [], description: "",
      };
    }
  }
}

export const DEFAULT_SETTINGS: Settings = { project: "dc1-network", profile: "admin", provider: "canonical/maas" };

export function makeEdge(source: string, target: string, nodes: TopoNode[]): TopoEdge | null {
  const s = nodes.find((n) => n.id === source), t = nodes.find((n) => n.id === target);
  if (!s || !t || s.id === t.id) return null;
  const ck = connectionKind(s.data.kind, t.data.kind);
  if (!ck) return null;
  const [a, b] = ck.swap ? [t.id, s.id] : [s.id, t.id];
  return { id: uid("e"), source: a, target: b, data: { kind: ck.kind } };
}

export function exampleDesign(): { nodes: TopoNode[]; edges: TopoEdge[]; settings: Settings } {
  const N = (id: string, x: number, y: number, data: NodeData): TopoNode => ({ id, type: "topo", position: { x, y }, data });
  const r = (start: string, end: string, type: "dynamic" | "reserved", comment: string) => ({ id: uid("r"), start, end, type, comment });
  const nodes: TopoNode[] = [
    N("rack01", 60, 0, { kind: "rack", name: "rack01", description: "Rack A controller" }),
    N("rack02", 330, 0, { kind: "rack", name: "rack02", description: "Rack B controller" }),
    N("tor-a", 60, 150, { kind: "switch", name: "tor-a", model: "Arista 7050X", notes: "Rack A top-of-rack" }),
    N("tor-b", 330, 150, { kind: "switch", name: "tor-b", model: "Arista 7050X", notes: "Rack B top-of-rack" }),
    N("edge-sw", 900, 150, { kind: "switch", name: "edge-sw1", model: "Juniper EX4300", notes: "Remote edge site" }),
    N("fab-dc1", 195, 300, { kind: "fabric", name: "fabric-dc1", description: "Main datacenter L2 domain" }),
    N("fab-edge", 900, 300, { kind: "fabric", name: "fabric-edge", description: "Edge site, DHCP relayed to dc1" }),
    N("sp-mgmt", -280, 300, { kind: "space", name: "mgmt", description: "PXE and management" }),
    N("sp-storage", -280, 420, { kind: "space", name: "storage", description: "Ceph cluster network" }),
    N("sp-public", -280, 540, { kind: "space", name: "public", description: "Tenant-facing" }),
    N("v-pxe", 0, 460, { kind: "vlan", name: "pxe", vid: 0, mtu: 1500, dhcp: true, primaryRack: "rack01", secondaryRack: "rack02", description: "Untagged PXE/provisioning" }),
    N("v-storage", 260, 460, { kind: "vlan", name: "storage", vid: 100, mtu: 9000, dhcp: false, primaryRack: "", secondaryRack: "", description: "Jumbo frames" }),
    N("v-public", 520, 460, { kind: "vlan", name: "public", vid: 200, mtu: 1500, dhcp: false, primaryRack: "", secondaryRack: "", description: "" }),
    N("v-edge", 900, 460, { kind: "vlan", name: "edge-pxe", vid: 0, mtu: 1500, dhcp: false, primaryRack: "", secondaryRack: "", description: "" }),
    N("s-pxe", 0, 640, { kind: "subnet", name: "pxe-dc1", cidr: "10.10.0.0/24", gateway: "10.10.0.1", dns: "10.10.0.2", managed: true, allowDns: true, allowProxy: true, description: "",
      ranges: [r("10.10.0.2", "10.10.0.20", "reserved", "infra"), r("10.10.0.200", "10.10.0.250", "dynamic", "enlistment/commissioning")] }),
    N("s-storage", 260, 640, { kind: "subnet", name: "storage-dc1", cidr: "10.10.100.0/24", gateway: "10.10.100.1", dns: "", managed: true, allowDns: false, allowProxy: false, description: "", ranges: [] }),
    N("s-public", 520, 640, { kind: "subnet", name: "public-dc1", cidr: "192.168.50.0/24", gateway: "192.168.50.1", dns: "1.1.1.1, 9.9.9.9", managed: true, allowDns: true, allowProxy: true, description: "",
      ranges: [r("192.168.50.2", "192.168.50.30", "reserved", "VIPs")] }),
    N("s-edge", 900, 640, { kind: "subnet", name: "pxe-edge", cidr: "10.30.0.0/24", gateway: "10.30.0.1", dns: "10.10.0.2", managed: true, allowDns: true, allowProxy: true, description: "",
      ranges: [r("10.30.0.100", "10.30.0.200", "dynamic", "relayed DHCP")] }),
  ];
  const pairs: [string, string][] = [
    ["rack01", "tor-a"], ["rack02", "tor-b"], ["tor-a", "fab-dc1"], ["tor-b", "fab-dc1"], ["edge-sw", "fab-edge"],
    ["fab-dc1", "v-pxe"], ["fab-dc1", "v-storage"], ["fab-dc1", "v-public"], ["fab-edge", "v-edge"],
    ["sp-mgmt", "v-pxe"], ["sp-storage", "v-storage"], ["sp-public", "v-public"], ["sp-mgmt", "v-edge"],
    ["v-pxe", "s-pxe"], ["v-storage", "s-storage"], ["v-public", "s-public"], ["v-edge", "s-edge"],
    ["rack01", "v-pxe"], ["rack02", "v-pxe"], ["v-edge", "v-pxe"],
  ];
  const edges = pairs.map(([a, b]) => makeEdge(a, b, nodes)!).filter(Boolean);
  return { nodes, edges, settings: { ...DEFAULT_SETTINGS } };
}
