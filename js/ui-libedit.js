// Library editor: component envelopes, terminal positions and exit directions, wire diameters, duct fill limit.
// Edits change the loaded library in this browser; "Download library JSON" saves it to put back on the Drive.
import { h, table } from "./dom.js";
import { download } from "./reports.js";
import { validateLibrary } from "./library.js";

const DIRS = [["", "– unconfirmed –"], ["1,0,0", "+X"], ["-1,0,0", "−X"], ["0,1,0", "+Y (up)"], ["0,-1,0", "−Y (down)"], ["0,0,1", "+Z (out of plate)"], ["0,0,-1", "−Z"]];
const num = (s) => { s = String(s ?? "").trim(); if (s === "") return null; const n = Number(s); return Number.isFinite(n) ? n : NaN; };
const confirm = (o, key) => { if (Array.isArray(o.unconfirmed)) { o.unconfirmed = o.unconfirmed.filter((k) => k !== key); if (!o.unconfirmed.length) delete o.unconfirmed; } };
const stamp = () => new Date().toISOString().slice(0, 10);

export function renderLibraryEditor(container, state, changed) {
  const lib = state.library;
  container.replaceChildren();
  if (!lib) return;
  const add = (...p) => container.append(...p.flat().filter((x) => x !== null && x !== undefined && x !== false));
  const touched = () => { lib.editedInApp = stamp(); state.libraryText = JSON.stringify(lib, null, 2); state.libraryDirty = true; changed(); };
  const numIn = (val, set, size = 6) => h("input", { type: "text", size, value: val ?? "", onchange: (e) => {
    const n = num(e.target.value);
    if (Number.isNaN(n)) { e.target.classList.add("badin"); return; }
    set(n); touched();
  } });

  const comp = lib.components.find((c) => c.id === state.editComp) ?? lib.components[0];
  state.editComp = comp.id;

  add(h("div", { class: "actions" },
    h("span", {}, "Library rev "),
    h("input", { type: "text", size: 6, value: lib.libraryRev, onchange: (e) => { lib.libraryRev = e.target.value.trim() || lib.libraryRev; touched(); } }),
    h("button", { type: "button", onclick: () => {
      const res = validateLibrary(lib);
      if (!res.ok) { window.alert(`The library has errors and was not saved:\n${res.errors.map((x) => `${x.path}: ${x.msg}`).join("\n")}`); return; }
      lib.date = stamp();
      download(`p8-loom-library_REV-${lib.libraryRev}.json`, JSON.stringify(lib, null, 2), "application/json");
      state.libraryDirty = false; changed();
    } }, "Download library JSON"),
    state.libraryDirty ? h("span", { class: "warn" }, "Library changed in this browser – download it and put it back on the Drive.") : null));

  // Component geometry
  add(h("h4", {}, "Component geometry"),
    h("p", { class: "muted" }, "Envelope L along X, W along Y, H off the plate (mm). Terminal position from the envelope corner at min X, min Y on the plate; exit = direction the wire leaves the terminal. Entering a value marks it confirmed."),
    h("div", { class: "actions" }, h("span", {}, "Component "),
      h("select", { onchange: (e) => { state.editComp = e.target.value; changed(); } },
        lib.components.map((c) => h("option", { value: c.id, selected: c.id === comp.id ? true : null }, `${c.defaultTag ?? "–"} · ${c.id} – ${c.name ?? ""}`)))));
  comp.envelope ??= { l: null, w: null, h: null };
  const env = comp.envelope;
  add(h("p", {}, "Envelope L ", numIn(env.l, (v) => { env.l = v; confirm(env, "l"); confirm(comp, "envelope"); }),
    " W ", numIn(env.w, (v) => { env.w = v; confirm(env, "w"); confirm(comp, "envelope"); }),
    " H ", numIn(env.h, (v) => { env.h = v; confirm(env, "h"); confirm(comp, "envelope"); }), " mm"));

  const rows = [];
  for (const k of comp.connectors) for (const t of k.terminals) {
    const pos = t.pos ?? {};
    const setPos = (axis) => (v) => {
      t.pos = { x: pos.x ?? null, y: pos.y ?? null, z: pos.z ?? null, [axis]: v };
      if (["x", "y", "z"].every((a) => typeof t.pos[a] === "number")) confirm(t, "pos"); else t.unconfirmed = [...new Set([...(t.unconfirmed ?? []), "pos"])];
    };
    const exitKey = t.exit ? `${t.exit.x},${t.exit.y},${t.exit.z}` : "";
    rows.push([k.id, `${t.id}${t.name && t.name !== t.id ? " " + t.name : ""}`,
      numIn(pos.x, setPos("x"), 5), numIn(pos.y, setPos("y"), 5), numIn(pos.z, setPos("z"), 5),
      h("select", { onchange: (e) => {
        const v = e.target.value;
        if (!v) { t.exit = null; } else { const [x, y, z] = v.split(",").map(Number); t.exit = { x, y, z }; confirm(t, "exit"); }
        touched();
      } }, [...DIRS, ...(exitKey && !DIRS.some((d) => d[0] === exitKey) ? [[exitKey, `custom ${exitKey}`]] : [])].map(([v, l]) => h("option", { value: v, selected: v === exitKey ? true : null }, l))),
      (t.unconfirmed ?? []).length || !t.pos || !t.exit ? h("span", { class: "unc" }, "unconfirmed") : h("span", { class: "ok" }, "✓")]);
  }
  add(table(["Connector", "Terminal", "X", "Y", "Z", "Exit", ""], rows),
    h("button", { type: "button", onclick: () => {
      // Copy the exit direction of the first terminal with one to every terminal of the same connector without one
      for (const k of comp.connectors) {
        const first = k.terminals.find((t) => t.exit);
        if (first) for (const t of k.terminals) if (!t.exit) { t.exit = { ...first.exit }; confirm(t, "exit"); }
      }
      touched();
    } }, "Copy each connector's first exit direction to its other terminals"));

  // Wire types and duct fill
  add(h("h4", {}, "Wire diameters and duct fill"),
    table(["Wire type", "Overall diameter (mm)", "Ferrule outer diameter (mm)"], lib.wireTypes.map((w) => [
      w.id, numIn(w.od, (v) => { w.od = v; confirm(w, "od"); }),
      (w.kind ?? "single") === "cable" ? "–" : numIn(w.ferruleOd, (v) => { w.ferruleOd = v; confirm(w, "ferruleOd"); })])),
    h("p", {}, "Maximum duct fill (%) ", numIn(lib.rules.ductFillMax, (v) => { lib.rules.ductFillMax = v; }, 4),
      h("span", { class: "muted" }, " Blank = fill shown but not checked against a limit.")));
}
