import type { Edge, Node } from "@xyflow/react";

export type Kind = "rack" | "switch" | "fabric" | "vlan" | "subnet" | "space";

export type IpRange = {
  id: string;
  type: "dynamic" | "reserved";
  start: string;
  end: string;
  comment: string;
};

export type RackData = { kind: "rack"; name: string; description: string };
export type SwitchData = { kind: "switch"; name: string; model: string; notes: string };
export type FabricData = { kind: "fabric"; name: string; description: string };
export type SpaceData = { kind: "space"; name: string; description: string };
export type VlanData = {
  kind: "vlan";
  name: string;
  vid: number;
  mtu: number;
  dhcp: boolean;
  primaryRack: string; // node id
  secondaryRack: string; // node id
  description: string;
};
export type SubnetData = {
  kind: "subnet";
  name: string;
  cidr: string;
  gateway: string;
  dns: string;
  managed: boolean;
  allowDns: boolean;
  allowProxy: boolean;
  ranges: IpRange[];
  description: string;
};

export type NodeData = RackData | SwitchData | FabricData | SpaceData | VlanData | SubnetData;
export type TopoNode = Node<NodeData, "topo">;

export type EdgeKind = "carries" | "contains" | "hosts" | "space" | "dhcp" | "uplink" | "relay";
export type TopoEdge = Edge<{ kind: EdgeKind }>;

export type Settings = {
  project: string;
  profile: string;
  provider: "maas/maas" | "canonical/maas";
};

export type Design = { version: 1; settings: Settings; nodes: TopoNode[]; edges: TopoEdge[] };

export const uid = (p = "n") => `${p}_${Math.random().toString(36).slice(2, 9)}`;
