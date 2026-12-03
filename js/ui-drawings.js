// Drawings panel (Phase 1): template, title block details, DXF downloads and PDF preview.
import { h, table } from "./dom.js";
import { buildDxf, checkTemplate, LOGO_FILE } from "./dxf.js";
import { dxfToSvg, printSvg } from "./dxfsvg.js";
import { loomDiagram, interconnect, panelLayout } from "./drawings.js";
import { download } from "./reports.js";

const today = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`; };
export const STAMPS = ["NOT FOR CONSTRUCTION", "FOR CONSTRUCTION", "NOT FOR PRODUCTION", "FOR PRODUCTION"];

export function drawingInfo(prj) {
  prj.drawingInfo ??= {};
  const d = prj.drawingInfo;
  d.product ??= ""; d.drawnBy ??= prj.author?.name ?? ""; d.drawnInitials ??= ""; d.date ??= "";
  d.checkedBy ??= ""; d.checkedDate ??= ""; d.approvedBy ??= ""; d.approvedDate ??= "";
  d.revDesc ??= "PRELIMINARY RELEASE"; d.stamp ??= "NOT FOR CONSTRUCTION";
  d.interconnect ??= { number: "", rev: "" }; d.layout ??= { number: "", rev: "" };
  return d;
}

function drawingList(prj, lib) {
  const d = drawingInfo(prj);
  const list = prj.packs.filter((p) => prj.wires.some((w) => w.pack === p.id)).map((p) => ({
    key: `loom:${p.id}`, kind: "Loom diagram", number: p.drawing, rev: p.rev, build: () => loomDiagram(prj, lib, p.id), editable: false,
  }));
  list.push({ key: "interconnect", kind: "Interconnect diagram (all packs)", number: d.interconnect.number, rev: d.interconnect.rev, build: () => interconnect(prj, lib), editable: d.interconnect });
  list.push({ key: "layout", kind: "Panel layout", number: d.layout.number, rev: d.layout.rev, build: () => panelLayout(prj, lib), editable: d.layout });
  return list;
}

function makeDxf(state, item) {
  const { project: prj } = state;
  const d = drawingInfo(prj);
  const dr = item.build();
  const attrs = {
    TITLE_1: item.number || "TBC", "TITLE 1": d.product, "TITLE 2": dr.title2, "TITLE 3": dr.title3,
    MNG_REVISION: item.rev || "", SHEET: "1 of 1",
    CREATED_BY: d.drawnBy, CREATED_DATE: d.date || today(), MODELLED_BY: "", MODELLED_DATE: "",
    CHECKED_BY: d.checkedBy, CHECKED_DATE: d.checkedDate, APPROVED_BY: d.approvedBy, APPROVED_DATE: d.approvedDate, MASS: "N/A",
  };
  const text = buildDxf(state.templateText, {
    sheet: dr.sheet, attrs, stamp: d.stamp,
    revRow: { rev: item.rev || "", date: d.date || today(), desc: (d.revDesc || "").toUpperCase(), drawn: d.drawnInitials.toUpperCase(), approved: "" },
    items: dr.items,
  });
  return { text, dr, name: `${(item.number || "TBC").replace(/[^\w.-]+/g, "_")}${item.rev ? "_REV-" + item.rev : ""}` };
}

export function renderDrawings(container, state, changed) {
  const { library: lib, project: prj } = state;
  container.replaceChildren();
  const add = (...p) => container.append(...p.flat().filter((x) => x !== null && x !== undefined && x !== false));
  if (!lib || !prj) { add(h("p", { class: "muted" }, "Load a library and create or open a project first.")); return; }
  const d = drawingInfo(prj);
  const inp = (val, set, size = 18, ph = "") => h("input", { type: "text", size, value: val ?? "", placeholder: ph, onchange: (e) => { set(e.target.value.trim()); changed(); } });

  add(h("p", { class: "muted" }, `Drawings are made on the Dynaflow A3 template DXF, loaded from the Drive (it is not stored on this site). Bigger sheets are used when needed, with the title block kept bottom right. Keep "${LOGO_FILE}" next to every DXF issued – the logo is linked, not embedded.`),
    h("div", { class: "actions" },
      h("label", { class: "button" }, "Load A3 template DXF…", h("input", { type: "file", accept: ".dxf", hidden: true, onchange: async (e) => {
        const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
        const text = await f.text();
        const problem = checkTemplate(text);
        if (problem) { window.alert(`${f.name}: ${problem}`); return; }
        state.templateText = text; state.templateName = f.name; changed();
      } })),
      h("span", { class: state.templateText ? "ok" : "bad" }, state.templateText ? `Template: ${state.templateName}` : "No template loaded"),
      h("label", { class: "button" }, "Load logo PNG (preview only)…", h("input", { type: "file", accept: "image/png", hidden: true, onchange: (e) => {
        const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
        const r = new FileReader(); r.onload = () => { state.logo = r.result; changed(); }; r.readAsDataURL(f);
      } })),
      state.logo ? h("span", { class: "ok" }, "Logo loaded") : h("span", { class: "muted" }, "No logo (preview shows a box)")));

  add(h("h3", {}, "Title block and revision"),
    table(["Field", "Value"], [
      ["Product (TITLE 1)", inp(d.product, (v) => { d.product = v; }, 40, "e.g. the product name")],
      ["Drawn by / initials", h("span", {}, inp(d.drawnBy, (v) => { d.drawnBy = v; }, 18, "N. UPADHYAY"), " ", inp(d.drawnInitials, (v) => { d.drawnInitials = v; }, 5, "NPU"))],
      ["Date (blank = today)", inp(d.date, (v) => { d.date = v; }, 12, today())],
      ["Checked by / date", h("span", {}, inp(d.checkedBy, (v) => { d.checkedBy = v; }, 12), " ", inp(d.checkedDate, (v) => { d.checkedDate = v; }, 12))],
      ["Approved by / date", h("span", {}, inp(d.approvedBy, (v) => { d.approvedBy = v; }, 12), " ", inp(d.approvedDate, (v) => { d.approvedDate = v; }, 12), h("span", { class: "muted" }, " Blank until approved on the Change Register."))],
      ["Revision description", inp(d.revDesc, (v) => { d.revDesc = v; }, 40)],
      ["Status stamp", h("select", { onchange: (e) => { d.stamp = e.target.value; changed(); } }, STAMPS.map((s) => h("option", { value: s, selected: s === d.stamp ? true : null }, s)))],
    ]));

  const list = drawingList(prj, lib);
  add(h("h3", {}, "Drawings"),
    table(["Drawing", "Drawing number", "Rev", "Sheet", "", ""], list.map((it) => {
      let sheet = "–";
      try { sheet = it.build().sheet; } catch { sheet = "error"; }
      return [
        it.kind,
        it.editable ? inp(it.number, (v) => { it.editable.number = v.toUpperCase(); }, 30, "drawing number (TBC)") : it.number,
        it.editable ? inp(it.rev, (v) => { it.editable.rev = v.toUpperCase(); }, 4) : (it.rev || h("span", { class: "muted" }, "set in Packs")),
        sheet,
        h("button", { type: "button", disabled: state.templateText ? null : true, onclick: () => {
          const r = makeDxf(state, it);
          if (r.dr.problems.length) window.alert(r.dr.problems.join("\n"));
          download(`${r.name}.dxf`, r.text, "application/dxf");
        } }, "DXF"),
        h("button", { type: "button", disabled: state.templateText ? null : true, onclick: () => {
          const r = makeDxf(state, it);
          const svg = dxfToSvg(r.text, { logo: state.logo });
          printSvg(svg.svg, svg.width, svg.height, r.name);
        } }, "Preview / PDF"),
      ];
    })),
    h("p", { class: "muted" }, "Preview / PDF opens the drawing in a new window and starts printing: choose \"Save as PDF\" and the paper size shown. Formal PDFs: plot the DXF from AutoCAD."));
}
