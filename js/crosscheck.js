// PLC Wiring Plan cross-check (Phase 0 step 8) and Rev-to-Rev wire comparison (Phase 1).
import { parseCsv } from "./csv.js";
import { componentById } from "./project.js";
import { scheduleRows, SCHEDULE_COLUMNS } from "./reports.js";

const norm = (s) => String(s ?? "").trim().replace(/\s+/g, " ");

// ---------------------------------------------------------------- PLC Wiring Plan
/** Parse the ZPPNL8 - PLC Wiring Plan sheet exported as CSV. Returns { controllers[], rows[] } or { error }. */
export function parsePlcPlan(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { error: "The file is empty." };
  const head = rows[0].map((s) => String(s));
  const controllers = [];
  head.forEach((hd, i) => {
    const m = /^\s*(\S+)\s*[\r\n]+\s*IO Allocation\s*$/i.exec(hd) ?? /^\s*(\S+)\s+IO Allocation\s*$/i.exec(hd);
    if (m) controllers.push({ id: m[1], col: i, notesCol: i + 1 < head.length ? i + 1 : -1 });
  });
  if (!controllers.length) return { error: 'No "<controller> IO Allocation" columns found – export the PLC Wiring Plan sheet as CSV.' };
  const idx = (re) => head.findIndex((x) => re.test(x));
  const cFn = 0, cWhere = idx(/internal/i), cType = idx(/analog/i), cVer = idx(/^\s*version\s*$/i);
  return {
    controllers,
    rows: rows.slice(1).map((r) => ({
      fn: norm(r[cFn]), where: cWhere >= 0 ? norm(r[cWhere]) : "", type: cType >= 0 ? norm(r[cType]) : "", version: cVer >= 0 ? norm(r[cVer]) : "",
      alloc: Object.fromEntries(controllers.map((c) => [c.id, { text: norm(r[c.col]), notes: c.notesCol >= 0 ? norm(r[c.notesCol]) : "" }])),
    })).filter((r) => r.fn),
  };
}

const IO = /^(AI|AO|DI|DO)\d+$/i;

/** Cross-check one controller column against the project. */
export function plcCrossCheck(prj, lib, plan, controllerId) {
  const pl = prj.placements.find((p) => p.component === controllerId) ?? prj.placements.find((p) => componentById(lib, p.component)?.partNumber?.includes(controllerId));
  if (!pl) return { error: `No tag in the project uses component ${controllerId}.` };
  const comp = componentById(lib, pl.component);
  const findTerm = (point) => {
    for (const k of comp.connectors) for (const t of k.terminals) if (t.id.toUpperCase() === point.toUpperCase()) return { k, t };
    return null;
  };
  const wiresAt = (k, t) => prj.wires.filter((w) => [w.from, w.to].some((r) => r?.tag === pl.tag && r.connector === k.id && r.terminal === t.id));
  const resAt = (k, t) => (prj.reservations ?? []).find((r) => r.tag === pl.tag && r.connector === k.id && r.terminal === t.id);

  const out = [];
  const allocated = new Set();
  for (const row of plan.rows) {
    const a = row.alloc[controllerId];
    if (!a || !a.text || /^n\/?a$/i.test(a.text)) continue;
    const point = a.text.split(/\s+/)[0];
    const hit = IO.test(point) ? findTerm(point) : null;
    if (!hit) { out.push({ level: "warning", fn: row.fn, version: row.version, point: a.text, status: IO.test(point) ? `${point} is not a terminal of ${comp.id} in the library` : "not an I/O point – not checked", wires: "", notes: a.notes }); continue; }
    allocated.add(`${hit.k.id}|${hit.t.id}`);
    const ws = wiresAt(hit.k, hit.t);
    const res = resAt(hit.k, hit.t);
    let level = "ok", status;
    if (ws.length) status = `wired: ${ws.map((w) => `${w.id} (${w.pack})`).join(", ")}`;
    else if (res) status = `reserved: ${res.reservedFor} – ${res.who}`;
    else { level = "warning"; status = "neither wired nor reserved"; }
    out.push({ level, fn: row.fn, version: row.version, point: `${pl.tag} ${hit.k.id} ${hit.t.id}`, status, wires: ws.map((w) => `${w.id}: ${w.function}`).join(" | "), notes: a.notes });
  }
  // Wired or reserved I/O terminals the plan does not allocate
  for (const k of comp.connectors) for (const t of k.terminals) {
    if (!IO.test(t.id) || allocated.has(`${k.id}|${t.id}`)) continue;
    const ws = wiresAt(k, t), res = resAt(k, t);
    if (ws.length) out.push({ level: "error", fn: "(not in the plan)", version: "", point: `${pl.tag} ${k.id} ${t.id}`, status: `wired but not allocated in the PLC Wiring Plan: ${ws.map((w) => w.id).join(", ")}`, wires: ws.map((w) => `${w.id}: ${w.function}`).join(" | "), notes: "" });
    else if (res) out.push({ level: "warning", fn: "(not in the plan)", version: "", point: `${pl.tag} ${k.id} ${t.id}`, status: `reserved (${res.reservedFor}) but not allocated in the plan`, wires: "", notes: "" });
  }
  return { tag: pl.tag, component: comp.id, rows: out };
}

// ---------------------------------------------------------------- Rev-to-Rev comparison
const CMP = ["From", "From terminal", "To", "To terminal", "Function", "Size (mm²)", "Colour", "Marking", "Length (mm)"];

/** Compare a pack in the project with a previous schedule (CSV in the Rev C layout). */
export function compareWithCsv(prj, lib, packId, text) {
  const rows = parseCsv(text);
  if (!rows.length) return { error: "The file is empty." };
  const head = rows[0].map(norm);
  const col = Object.fromEntries(SCHEDULE_COLUMNS.map((c) => [c, head.indexOf(c)]));
  const missing = ["Wire", ...CMP].filter((c) => col[c] < 0);
  if (missing.length) return { error: `Missing columns: ${missing.join(", ")}` };
  const old = new Map(rows.slice(1).filter((r) => norm(r[col.Wire])).map((r) => [norm(r[col.Wire]), Object.fromEntries(CMP.map((c) => [c, norm(r[col[c]])]))]));
  const cur = new Map(scheduleRows(prj, lib, packId).map((r) => [r.cells[0], Object.fromEntries(CMP.map((c) => [c, norm(r.cells[SCHEDULE_COLUMNS.indexOf(c)])]))]));
  const same = (a, b, c) => (c === "Size (mm²)" ? Number(a) === Number(b) || a.toLowerCase() === b.toLowerCase() : a.toUpperCase() === b.toUpperCase());
  const res = { added: [], removed: [], changed: [], unchanged: 0 };
  for (const [id, o] of old) {
    const n = cur.get(id);
    if (!n) { res.removed.push({ id, desc: `${o.From} ${o["From terminal"]} → ${o.To} ${o["To terminal"]} (${o.Function})` }); continue; }
    const diffs = CMP.filter((c) => !same(o[c], n[c], c)).map((c) => ({ field: c, from: o[c], to: n[c] }));
    if (diffs.length) res.changed.push({ id, diffs }); else res.unchanged++;
  }
  for (const [id, n] of cur) if (!old.has(id)) res.added.push({ id, desc: `${n.From} ${n["From terminal"]} → ${n.To} ${n["To terminal"]} (${n.Function})` });
  const key = (x) => x.id.replace(/\d+/, (d) => d.padStart(5, "0"));
  for (const k of ["added", "removed", "changed"]) res[k].sort((a, b) => key(a).localeCompare(key(b)));
  return res;
}

export function comparisonMarkdown(pack, oldLabel, newLabel, res) {
  const today = new Date().toISOString().slice(0, 10);
  const c = (s) => String(s ?? "").replace(/\|/g, "\\|");
  const md = ["---", `title: "${pack.drawing} – Wire Comparison ${oldLabel} to ${newLabel}"`, `date: ${today}`, "---", "",
    `Comparison of **${pack.drawing}** (${pack.id}): ${oldLabel} → ${newLabel}. ${res.added.length} added, ${res.removed.length} removed, ${res.changed.length} changed, ${res.unchanged} unchanged.`, ""];
  md.push("# Added", "", res.added.length ? ["| Wire | Connection |", "| --- | --- |", ...res.added.map((x) => `| ${x.id} | ${c(x.desc)} |`)].join("\n") : "None.", "");
  md.push("# Removed", "", res.removed.length ? ["| Wire | Connection |", "| --- | --- |", ...res.removed.map((x) => `| ${x.id} | ${c(x.desc)} |`)].join("\n") : "None.", "");
  md.push("# Changed", "", res.changed.length ? ["| Wire | Field | Was | Now |", "| --- | --- | --- | --- |", ...res.changed.flatMap((x) => x.diffs.map((d, i) => `| ${i ? "" : x.id} | ${d.field} | ${c(d.from)} | ${c(d.to)} |`))].join("\n") : "None.", "");
  return md.join("\n");
}
