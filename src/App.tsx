import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import {
  Background, BackgroundVariant, ConnectionMode, Controls, MarkerType, MiniMap, ReactFlow, ReactFlowProvider,
  useEdgesState, useNodesState, useReactFlow, type Connection, type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./styles.css";
import type { Design, Kind, NodeData, Settings, TopoEdge, TopoNode } from "./types";
import { uid } from "./types";
import { buildModel, connectionKind, EDGE_LABEL } from "./model";
import { DEFAULT_SETTINGS, defaultData, exampleDesign, KIND_META, makeEdge } from "./defaults";
import { ModelContext, nodeTypes } from "./TopoNode";
import { Inspector } from "./Inspector";
import { ExportModal } from "./ExportModal";

const STORAGE = "maas-network-canvas:v1";
const KINDS: Kind[] = ["rack", "switch", "fabric", "space", "vlan", "subnet"];

function loadInitial(): Design {
  try {
    const raw = localStorage.getItem(STORAGE);
    if (raw) {
      const d = JSON.parse(raw) as Design;
      if (d.version === 1 && Array.isArray(d.nodes)) return { ...d, settings: { ...DEFAULT_SETTINGS, ...d.settings, provider: DEFAULT_SETTINGS.provider } };
    }
  } catch { /* fall through to example */ }
  return { version: 1, ...exampleDesign() };
}

const EDGE_COLOR: Record<string, string> = {
  carries: "#7c8798", contains: "#4c9aff", hosts: "#36b37e", space: "#b583f2",
  dhcp: "#e95420", uplink: "#7c8798", relay: "#f5a623",
};

function Canvas() {
  const initial = useMemo(loadInitial, []);
  const [nodes, setNodes, onNodesChange] = useNodesState<TopoNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<TopoEdge>(initial.edges);
  const [settings, setSettings] = useState<Settings>(initial.settings);
  const [showExport, setShowExport] = useState(false);
  const { screenToFlowPosition, setCenter, getViewport, fitView } = useReactFlow();
  const wrapper = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const model = useMemo(() => buildModel(nodes, edges), [nodes, edges]);
  const selected = nodes.find((n) => n.selected) ?? null;
  const errors = model.issues.filter((i) => i.level === "error").length;
  const warnings = model.issues.length - errors;

  useEffect(() => {
    const t = setTimeout(() => {
      const clean = nodes.map(({ id, type, position, data }) => ({ id, type, position, data }));
      const cleanEdges = edges.map(({ id, source, target, data }) => ({ id, source, target, data }));
      localStorage.setItem(STORAGE, JSON.stringify({ version: 1, settings, nodes: clean, edges: cleanEdges }));
    }, 300);
    return () => clearTimeout(t);
  }, [nodes, edges, settings]);

  const styledEdges = useMemo<Edge[]>(() => edges.map((e) => {
    const kind = e.data?.kind ?? "contains";
    let label = EDGE_LABEL[kind];
    if (kind === "dhcp") {
      const v = model.get.vlan.get(e.target);
      label = !v?.d.dhcp ? "DHCP off" : v.primary === e.source ? "DHCP primary" : v.secondary === e.source ? "DHCP secondary" : "unused";
    }
    const color = EDGE_COLOR[kind];
    return {
      ...e,
      type: "smoothstep",
      label: label || undefined,
      animated: kind === "relay",
      style: { stroke: color, strokeWidth: e.selected ? 3 : 1.6, strokeDasharray: kind === "uplink" || kind === "carries" ? "5 4" : undefined },
      labelStyle: { fill: color, fontSize: 10, fontWeight: 600 },
      labelBgStyle: { fill: "#10151d" },
      labelBgPadding: [4, 2] as [number, number],
      markerEnd: kind === "relay" ? { type: MarkerType.ArrowClosed, color } : undefined,
    };
  }), [edges, model]);

  const isValidConnection = useCallback((c: Connection | Edge) => {
    const s = nodes.find((n) => n.id === c.source), t = nodes.find((n) => n.id === c.target);
    if (!s || !t || s.id === t.id) return false;
    return !!connectionKind(s.data.kind, t.data.kind);
  }, [nodes]);

  const onConnect = useCallback((c: Connection) => {
    const e = makeEdge(c.source, c.target, nodes);
    if (!e) return;
    setEdges((es) => es.some((x) => x.source === e.source && x.target === e.target) ? es : [...es, e]);
  }, [nodes, setEdges]);

  const addNode = useCallback((kind: Kind, position?: { x: number; y: number }) => {
    const parent = nodes.find((n) => n.selected);
    let pos = position;
    if (!pos) {
      if (parent) pos = { x: parent.position.x + 20 + Math.random() * 60, y: parent.position.y + 170 };
      else {
        const r = wrapper.current!.getBoundingClientRect();
        pos = screenToFlowPosition({ x: r.left + r.width / 2 - 90, y: r.top + r.height / 2 - 40 });
      }
    }
    const node: TopoNode = { id: uid(kind), type: "topo", position: pos, data: defaultData(kind, nodes), selected: true };
    const next = [...nodes.map((n) => ({ ...n, selected: false })), node];
    setNodes(next);
    if (parent && !position) {
      const e = makeEdge(parent.id, node.id, next);
      if (e) setEdges((es) => [...es, e]);
    }
  }, [nodes, setNodes, setEdges, screenToFlowPosition]);

  const onDrop = useCallback((ev: DragEvent) => {
    ev.preventDefault();
    const kind = ev.dataTransfer.getData("application/maas-kind") as Kind;
    if (!KINDS.includes(kind)) return;
    addNode(kind, screenToFlowPosition({ x: ev.clientX - 90, y: ev.clientY - 30 }));
  }, [addNode, screenToFlowPosition]);

  const updateNode = useCallback((id: string, patch: Partial<NodeData>) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } as NodeData } : n)));
  }, [setNodes]);

  const deleteNode = useCallback((id: string) => {
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
  }, [setNodes, setEdges]);

  const selectNode = useCallback((id: string) => {
    const n = nodes.find((x) => x.id === id);
    setNodes((ns) => ns.map((x) => ({ ...x, selected: x.id === id })));
    setEdges((es) => es.map((x) => ({ ...x, selected: false })));
    if (n) setCenter(n.position.x + 90, n.position.y + 40, { zoom: Math.max(getViewport().zoom, 0.9), duration: 350 });
  }, [nodes, setNodes, setEdges, setCenter, getViewport]);

  const loadDesign = (d: { nodes: TopoNode[]; edges: TopoEdge[]; settings?: Settings }) => {
    setNodes(d.nodes);
    setEdges(d.edges);
    if (d.settings) setSettings({ ...DEFAULT_SETTINGS, ...d.settings, provider: DEFAULT_SETTINGS.provider });
    setTimeout(() => fitView({ padding: 0.15, duration: 300 }), 50);
  };

  const saveJson = () => {
    const design: Design = {
      version: 1, settings,
      nodes: nodes.map(({ id, type, position, data }) => ({ id, type, position, data })),
      edges: edges.map(({ id, source, target, data }) => ({ id, source, target, data })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(design, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: `${settings.project || "maas-network"}.json` }).click();
    URL.revokeObjectURL(url);
  };

  const importJson = async (file: File) => {
    try {
      const d = JSON.parse(await file.text()) as Design;
      if (d.version !== 1 || !Array.isArray(d.nodes) || !Array.isArray(d.edges)) throw new Error("bad format");
      loadDesign(d);
    } catch {
      alert("That file is not a MAAS Network Canvas design.");
    }
  };

  return (
    <ModelContext.Provider value={model}>
      <div className="app">
        <header className="topbar">
          <div className="brand">
            <span className="logo" aria-hidden><i /><i /><i /></span>
            <span>MAAS Network Canvas</span>
          </div>
          <input className="project" value={settings.project} aria-label="Project name"
            onChange={(e) => setSettings({ ...settings, project: e.target.value })} />
          <div className="spacer" />
          <button className="btn ghost" onClick={() => loadDesign(exampleDesign())}>Load example</button>
          <button className="btn ghost" onClick={() => { if (confirm("Clear the canvas?")) loadDesign({ nodes: [], edges: [] }); }}>New</button>
          <button className="btn ghost" onClick={() => fileInput.current?.click()}>Import</button>
          <button className="btn ghost" onClick={saveJson}>Save JSON</button>
          <input ref={fileInput} type="file" accept="application/json,.json" hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = ""; }} />
          <button className="status" onClick={() => setNodes((ns) => ns.map((n) => ({ ...n, selected: false })))}
            title="Show validation">
            {errors > 0 && <span className="cnt err">{errors}</span>}
            {warnings > 0 && <span className="cnt warn">{warnings}</span>}
            {errors + warnings === 0 && <span className="okdot" />}
            {errors ? "errors" : warnings ? "warnings" : "valid"}
          </button>
          <button className="btn primary" onClick={() => setShowExport(true)}>Export</button>
        </header>

        <aside className="palette">
          <div className="section">Components</div>
          {KINDS.map((k) => (
            <button key={k} className={`pal k-${k}`} draggable
              onDragStart={(e) => { e.dataTransfer.setData("application/maas-kind", k); e.dataTransfer.effectAllowed = "move"; }}
              onClick={() => addNode(k)}
              title="Drag onto the canvas, or click to add (connects to the selected node when possible)">
              <span className="tag">{KIND_META[k].tag}</span>
              <span className="pal-label">{KIND_META[k].label}</span>
              <span className="pal-hint">{KIND_META[k].hint}</span>
            </button>
          ))}
          <p className="pal-foot">Drag between node handles to connect. Click a component with a node selected to add and link it in one step.</p>
        </aside>

        <main className="canvas" ref={wrapper} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }} onDrop={onDrop}>
          <ReactFlow<TopoNode, Edge>
            nodes={nodes}
            edges={styledEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange as never}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            connectionMode={ConnectionMode.Loose}
            deleteKeyCode={["Backspace", "Delete"]}
            fitView
            fitViewOptions={{ padding: 0.15 }}
            snapToGrid
            snapGrid={[10, 10]}
            forceColorMode="dark"
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#2a3340" />
            <Controls />
            <MiniMap style={{ width: 180, height: 120 }} pannable zoomable nodeColor={(n) => `var(--k-${(n.data as NodeData).kind})`} maskColor="rgba(10,13,18,.7)" />
          </ReactFlow>
          {nodes.length === 0 && (
            <div className="empty">
              <h3>Start your network</h3>
              <p>Drag a fabric onto the canvas, or load the example datacenter.</p>
              <button className="btn primary" onClick={() => loadDesign(exampleDesign())}>Load example</button>
            </div>
          )}
        </main>

        <aside className="side">
          <Inspector node={selected} model={model} onChange={updateNode} onDelete={deleteNode} onSelect={selectNode} />
        </aside>

        {showExport && <ExportModal model={model} settings={settings} setSettings={setSettings} onClose={() => setShowExport(false)} />}
      </div>
    </ModelContext.Provider>
  );
}

export default function App() {
  return <ReactFlowProvider><Canvas /></ReactFlowProvider>;
}
