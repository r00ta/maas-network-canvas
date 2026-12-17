import { useMemo, useState } from "react";
import type { Model } from "./model";
import type { Settings } from "./types";
import { generateCli } from "./gen/cli";
import { generateTerraform } from "./gen/terraform";

type Tab = "cli" | "tf";

function highlight(code: string, tab: Tab) {
  return code.split("\n").map((line, i) => {
    const trimmed = line.trimStart();
    if (trimmed.startsWith("#")) return <div key={i} className="c-comment">{line || " "}</div>;
    const parts = line.split(/("(?:[^"\\]|\\.)*"|'[^']*')/g);
    return (
      <div key={i}>
        {parts.map((p, j) => {
          if (j % 2 === 1) return <span key={j} className="c-str">{p}</span>;
          if (tab === "tf") {
            return p.split(/\b(resource|data|variable|provider|terraform|true|false)\b/g).map((q, k) =>
              k % 2 === 1 ? <span key={k} className="c-kw">{q}</span> : q);
          }
          return p.split(/(\bmaas\b|\$\{?[A-Za-z_][A-Za-z0-9_]*\}?)/g).map((q, k) =>
            k % 2 === 1 ? <span key={k} className={q === "maas" ? "c-kw" : "c-var"}>{q}</span> : q);
        })}
        {line === "" && " "}
      </div>
    );
  });
}

export function ExportModal({ model, settings, setSettings, onClose }: {
  model: Model; settings: Settings; setSettings: (s: Settings) => void; onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("cli");
  const [copied, setCopied] = useState(false);
  const code = useMemo(
    () => (tab === "cli" ? generateCli(model, settings) : generateTerraform(model, settings)),
    [tab, model, settings],
  );
  const errors = model.issues.filter((i) => i.level === "error").length;
  const file = tab === "cli" ? "maas-network.sh" : "main.tf";

  const copy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([code], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: file });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Export">
        <div className="modal-head">
          <div className="tabs">
            <button className={tab === "cli" ? "on" : ""} onClick={() => setTab("cli")}>MAAS CLI script</button>
            <button className={tab === "tf" ? "on" : ""} onClick={() => setTab("tf")}>Terraform</button>
          </div>
          <div className="modal-opts">
            {tab === "cli" ? (
              <label>Profile <input value={settings.profile} onChange={(e) => setSettings({ ...settings, profile: e.target.value })} /></label>
            ) : (
              <label>Provider
                <select value={settings.provider} onChange={(e) => setSettings({ ...settings, provider: e.target.value as Settings["provider"] })}>
                  <option value="maas/maas">maas/maas (~&gt; 1.3)</option>
                  <option value="canonical/maas">canonical/maas (~&gt; 2.0)</option>
                </select>
              </label>
            )}
            <button className="btn" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
            <button className="btn primary" onClick={download}>Download {file}</button>
            <button className="btn ghost" onClick={onClose} aria-label="Close">Close</button>
          </div>
        </div>
        {errors > 0 && (
          <div className="banner">{errors} validation error{errors > 1 ? "s" : ""} in the design. Incomplete objects are skipped, and MAAS may reject the rest. Fix them in the Design panel first.</div>
        )}
        <pre className="code">{highlight(code, tab)}</pre>
      </div>
    </div>
  );
}
