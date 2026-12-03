// Outputs panel: generated tables and schedule exports per pack.
import { h, table } from "./dom.js";
import * as R from "./reports.js";
import { parsePlcPlan, plcCrossCheck, compareWithCsv, comparisonMarkdown } from "./crosscheck.js";

export function renderReports(container, state) {
  const { library: lib, project: prj } = state;
  container.replaceChildren();
  const add = (...p) => container.append(...p.flat().filter((x) => x !== null && x !== undefined && x !== false));
  if (!lib || !prj) { add(h("p", { class: "muted" }, "Load a library and create or open a project first.")); return; }

  const packs = prj.packs.filter((p) => prj.wires.some((w) => w.pack === p.id) || p.role === "base");
  const cur = packs.find((p) => p.id === state.reportPack) ?? packs[0];
  if (!cur) return;
  state.reportPack = cur.id;
  const stamp = new Date().toISOString().slice(0, 10);
  const fileBase = `${cur.drawing}${cur.rev ? "_REV-" + cur.rev : ""}`;

  add(h("div", { class: "actions" }, h("span", {}, "Pack "),
      h("select", { onchange: (e) => { state.reportPack = e.target.value; renderReports(container, state); } },
        packs.map((p) => h("option", { value: p.id, selected: p.id === cur.id ? true : null }, `${p.id} – ${p.drawing}`))),
      h("button", { type: "button", onclick: () => R.download(`${fileBase}_schedule.md`, R.scheduleMarkdown(prj, lib, cur.id), "text/markdown") }, "Export schedule (EngDocs Markdown)"),
      h("button", { type: "button", onclick: () => R.download(`${fileBase}_schedule.csv`, R.scheduleCsv(prj, lib, cur.id), "text/csv") }, "Export schedule (CSV)")),
    h("p", { class: "muted" }, `Dwg column = pack drawing number. Length = measured length where entered, else the estimate (source shown). Exported ${stamp}.`));

  const rows = R.scheduleRows(prj, lib, cur.id);
  add(h("h3", {}, `Wire schedule – ${cur.drawing} (${rows.length} wires)`),
    h("div", { class: "scroll" }, table([...R.SCHEDULE_COLUMNS, "Length source"], rows.map((r) => [...r.cells.map((c, i) => (i === 9 ? h("code", {}, c) : c)), r.length.source]))));

  const ch = R.daisyChains(prj, cur.id);
  const sh = R.sharedTerminals(prj, lib, cur.id);
  add(h("h3", {}, "Daisy chains and shared terminals"),
    ch.length ? table(["Chain", "Wires"], ch.map((c, i) => [i + 1, c.join(", ")])) : h("p", {}, "No daisy chains."),
    sh.length ? table(["Terminal", "Wires", "Sizes (mm²)", "Termination"], sh.map((s) => [s.point, s.wires, s.sizes, s.termination === "ferrule" ? "twin-entry ferrule" : s.termination])) : null);

  if (cur.role === "base") {
    const rp = R.reservedPointsTable(prj);
    add(h("h3", {}, "Free and reserved points"),
      rp.length ? table(["Point", "Reserved for", "Who connects", "Packs allowed", "Used by"], rp.map((r) => [r.point, r.reservedFor, r.who, r.packs || "–", r.used ? h("span", { class: "warn" }, r.used) : "free"])) : h("p", { class: "muted" }, "No reserved points imported."));
  } else {
    const ll = R.landingList(prj, cur.id);
    add(h("h3", {}, "Landing points on the base loom"),
      ll.length ? table(["Point", "Reserved for", "Wires"], ll.map((r) => [r.point, r.reservedFor, r.wires || "not used"])) : h("p", { class: "muted" }, "No reserved points for this pack."));
  }

  add(h("h3", {}, "Ferrules and end fittings"), table(["Item", "Qty"], R.ferruleCounts(prj, lib, cur.id).map((f) => [f.item, f.qty])),
    h("h3", {}, "Total length per size and colour"),
    table(["Size (mm²)", "Colour", "Wires", "Total length (mm)", "Lengths TBC"], R.lengthTotals(prj, lib, cur.id).map((t) => [t.size, t.colour, t.wires, t.length, t.unknown || ""])));

  // ---- Rev-to-Rev comparison
  add(h("h3", {}, `Compare ${cur.id} with a previous revision`),
    h("p", { class: "muted" }, "Load the previous schedule as CSV (Rev C column layout, e.g. an earlier export from this app)."),
    h("div", { class: "actions" },
      h("input", { type: "text", size: 10, placeholder: "was, e.g. Rev C", value: state.cmpOld ?? "", onchange: (e) => { state.cmpOld = e.target.value.trim(); } }),
      h("input", { type: "text", size: 10, placeholder: "now, e.g. Rev D", value: state.cmpNew ?? "", onchange: (e) => { state.cmpNew = e.target.value.trim(); } }),
      h("label", { class: "button" }, "Load previous schedule CSV…", h("input", { type: "file", accept: ".csv,text/csv", hidden: true, onchange: async (e) => {
        const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
        state.cmp = { pack: cur.id, file: f.name, ...compareWithCsv(prj, lib, cur.id, await f.text()) };
        renderReports(container, state);
      } }))));
  const cmp = state.cmp?.pack === cur.id ? state.cmp : null;
  if (cmp?.error) add(h("p", { class: "bad" }, cmp.error));
  else if (cmp) {
    add(h("p", {}, `${cmp.file}: ${cmp.added.length} added, ${cmp.removed.length} removed, ${cmp.changed.length} changed, ${cmp.unchanged} unchanged.`),
      cmp.added.length ? table(["Added", "Connection"], cmp.added.map((x) => [x.id, x.desc])) : null,
      cmp.removed.length ? table(["Removed", "Connection"], cmp.removed.map((x) => [x.id, x.desc])) : null,
      cmp.changed.length ? h("div", { class: "issue-list" }, table(["Changed", "Field", "Was", "Now"], cmp.changed.flatMap((x) => x.diffs.map((d, i) => [i ? "" : x.id, d.field, d.from, d.to])))) : null,
      h("button", { type: "button", onclick: () => R.download(`${cur.drawing}_wire-comparison.md`, comparisonMarkdown(cur, state.cmpOld || cmp.file, state.cmpNew || "current", cmp), "text/markdown") }, "Export comparison (Markdown)"));
  }

  // ---- PLC Wiring Plan cross-check
  add(h("h3", {}, "PLC Wiring Plan cross-check"),
    h("p", { class: "muted" }, "Export the ZPPNL8 - PLC Wiring Plan sheet as CSV (File → Download → CSV) and load it. Every allocated I/O point should be wired or reserved; every wired or reserved I/O terminal should be in the plan."),
    h("div", { class: "actions" },
      h("label", { class: "button" }, "Load PLC Wiring Plan CSV…", h("input", { type: "file", accept: ".csv,text/csv", hidden: true, onchange: async (e) => {
        const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
        state.plcPlan = { file: f.name, ...parsePlcPlan(await f.text()) };
        if (!state.plcPlan.error) state.plcController = state.plcPlan.controllers.find((c) => prj.placements.some((p) => p.component === c.id))?.id ?? state.plcPlan.controllers[0].id;
        renderReports(container, state);
      } })),
      state.plcPlan && !state.plcPlan.error ? h("select", { onchange: (e) => { state.plcController = e.target.value; renderReports(container, state); } },
        state.plcPlan.controllers.map((c) => h("option", { value: c.id, selected: c.id === state.plcController ? true : null }, c.id))) : null));
  if (state.plcPlan?.error) add(h("p", { class: "bad" }, state.plcPlan.error));
  else if (state.plcPlan) {
    const r = plcCrossCheck(prj, lib, state.plcPlan, state.plcController);
    if (r.error) add(h("p", { class: "bad" }, r.error));
    else {
      const n = { ok: 0, warning: 0, error: 0 };
      for (const x of r.rows) n[x.level]++;
      add(h("p", {}, `${state.plcPlan.file} – ${state.plcController} (tag ${r.tag}): `, h("span", { class: "ok" }, `${n.ok} OK`), " · ", h("span", { class: n.warning ? "warn" : "ok" }, `${n.warning} warnings`), " · ", h("span", { class: n.error ? "bad" : "ok" }, `${n.error} errors`)),
        h("div", { class: "issue-list" }, table(["", "Function (plan)", "Version", "Point", "Status", "Wires"], r.rows.map((x) => [
          h("span", { class: x.level === "ok" ? "ok" : x.level === "warning" ? "warn" : "bad" }, x.level), x.fn, x.version, x.point, x.status, x.wires]))));
    }
  }
}
