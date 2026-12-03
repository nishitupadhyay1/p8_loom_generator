// Minimal DXF paper-space -> SVG renderer for the PDF preview (print from the browser).
// Handles LINE, LWPOLYLINE, CIRCLE, ARC, TEXT, MTEXT, ATTRIB, INSERT (nested), ACAD_TABLE (via its block), IMAGE.
import { parse } from "./dxf.js";

const ACI = { 1: "#d00000", 2: "#c8a000", 3: "#00a000", 4: "#00a0a0", 5: "#0030d0", 6: "#b000b0", 8: "#808080", 9: "#a0a0a0", 30: "#e07000" };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function entitiesOf(P, from, to) {
  const out = [];
  let cur = null;
  for (let i = from; i < to; i++) {
    const [c, v] = P[i];
    if (c === "0") { if (cur) out.push(cur); cur = { type: v, g: [] }; continue; }
    cur?.g.push([c, v]);
  }
  if (cur) out.push(cur);
  return out;
}
const num = (e, c, d = 0) => { const x = e.g.find((p) => p[0] === c); return x ? Number(x[1]) : d; };
const str = (e, c, d = "") => { const x = e.g.find((p) => p[0] === c); return x ? x[1] : d; };
const all = (e, c) => e.g.filter((p) => p[0] === c).map((p) => p[1]);

// MTEXT -> lines of { text, k } where k is the height factor at the start of the line.
function mtextLines(s) {
  const lines = [];
  let cur = "", k = 1, lineK = 1;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "{" || ch === "}") continue;
    if (ch !== "\\") { cur += ch; continue; }
    const c = s[i + 1];
    if (c === "P") { lines.push({ text: cur, k: lineK }); cur = ""; lineK = k; i++; continue; }
    if (c === "~") { cur += " "; i++; continue; }
    if (c === "\\" || c === "{" || c === "}") { cur += c; i++; continue; }
    const end = s.indexOf(";", i);
    const arg = end > 0 ? s.slice(i + 2, end) : "";
    if (c === "H") {
      const m = /^([0-9.]+)(x?)$/.exec(arg);
      if (m) { k = m[2] ? k * Number(m[1]) : Number(m[1]) / 1e9 || k; if (!cur.trim()) lineK = k; }
    }
    if ("HWQTACpLlOoKkFfS".includes(c)) { i = end > 0 ? end : i + 1; continue; }
    i++;
  }
  lines.push({ text: cur, k: lineK });
  return lines.filter((l) => l.text.trim());
}

export function dxfToSvg(text, { logo = null } = {}) {
  const P = parse(text);
  // Blocks
  const blocks = new Map();
  const sec = (name) => { const s = P.findIndex(([c, v], i) => c === "0" && v === "SECTION" && P[i + 1]?.[1] === name); let e = s; while (e < P.length && !(P[e][0] === "0" && P[e][1] === "ENDSEC")) e++; return [s + 2, e]; };
  const [bs, be] = sec("BLOCKS");
  const bents = entitiesOf(P, bs, be);
  let curBlock = null;
  for (const e of bents) {
    if (e.type === "BLOCK") { curBlock = { name: str(e, "2"), base: [num(e, "10"), num(e, "20")], ents: [] }; blocks.set(curBlock.name, curBlock); continue; }
    if (e.type === "ENDBLK") { curBlock = null; continue; }
    curBlock?.ents.push(e);
  }
  const [es, ee] = sec("ENTITIES");
  const ents = entitiesOf(P, es, ee).filter((e) => str(e, "67").trim() === "1");
  // Image definition for the logo
  let pxW = 0, pxH = 0;
  const out = [];
  const stroke = (e) => ACI[Number(str(e, "62", "0"))] ?? "#000";

  function draw(list, M) {
    // M: [a,b,c,d,e,f] affine (x' = a x + c y + e, y' = b x + d y + f)
    const tp = (x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
    const sc = Math.hypot(M[0], M[1]);
    for (const e of list) {
      const col = stroke(e);
      switch (e.type) {
        case "LINE": { const [x1, y1] = tp(num(e, "10"), num(e, "20")); const [x2, y2] = tp(num(e, "11"), num(e, "21")); out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}"/>`); break; }
        case "LWPOLYLINE": {
          const xs = all(e, "10").map(Number), ys = all(e, "20").map(Number);
          const pts = xs.map((x, i) => tp(x, ys[i]).join(",")).join(" ");
          const closed = (num(e, "70") & 1) === 1;
          out.push(`<${closed ? "polygon" : "polyline"} points="${pts}" fill="none" stroke="${col}"/>`); break;
        }
        case "CIRCLE": { const [x, y] = tp(num(e, "10"), num(e, "20")); out.push(`<circle cx="${x}" cy="${y}" r="${num(e, "40") * sc}" fill="none" stroke="${col}"/>`); break; }
        case "ARC": {
          const cx = num(e, "10"), cy = num(e, "20"), r = num(e, "40"), a0 = num(e, "50") * Math.PI / 180, a1 = num(e, "51") * Math.PI / 180;
          const [x0, y0] = tp(cx + r * Math.cos(a0), cy + r * Math.sin(a0)); const [x1, y1] = tp(cx + r * Math.cos(a1), cy + r * Math.sin(a1));
          let sweep = a1 - a0; if (sweep < 0) sweep += 2 * Math.PI;
          out.push(`<path d="M${x0},${y0} A${r * sc},${r * sc} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x1},${y1}" fill="none" stroke="${col}"/>`); break;
        }
        case "TEXT": case "ATTRIB": {
          if (e.type === "ATTRIB" && (num(e, "70") & 1)) break; // invisible
          const s = str(e, "1"); if (!s.trim()) break;
          const hal = num(e, "72"), useAlign = hal > 0 || num(e, "73") > 0;
          const [x, y] = useAlign ? tp(num(e, "11"), num(e, "21")) : tp(num(e, "10"), num(e, "20"));
          const h = num(e, "40", 2.5) * sc, rot = num(e, "50");
          const anchor = hal === 1 || hal === 4 ? "middle" : hal === 2 ? "end" : "start";
          out.push(`<text transform="translate(${x},${y}) scale(1,-1) rotate(${-rot})" font-size="${h / 0.72}" text-anchor="${anchor}" fill="${col}">${esc(s)}</text>`); break;
        }
        case "MTEXT": {
          const lines = mtextLines(all(e, "3").join("") + str(e, "1")); if (!lines.length) break;
          const [x, y] = tp(num(e, "10"), num(e, "20"));
          const h = num(e, "40", 2.5) * sc, ap = num(e, "71", 1);
          const anchor = [2, 5, 8].includes(ap) ? "middle" : [3, 6, 9].includes(ap) ? "end" : "start";
          const boxW = num(e, "41", 0) * sc;
          const wrapped = [];
          for (const l of lines) {
            const per = boxW > 0 ? Math.max(4, Math.floor(boxW / (h * l.k * 0.62))) : Infinity;
            if (l.text.length <= per) { wrapped.push(l); continue; }
            let line = "";
            for (const word of l.text.split(/\s+/)) {
              if ((line + " " + word).trim().length > per && line) { wrapped.push({ text: line, k: l.k }); line = word; } else line = (line + " " + word).trim();
            }
            if (line) wrapped.push({ text: line, k: l.k });
          }
          let yy = y;
          for (const l of wrapped) {
            const hh = h * l.k;
            yy -= hh * 1.35;
            out.push(`<text transform="translate(${x},${yy}) scale(1,-1)" font-size="${hh / 0.72}" text-anchor="${anchor}" fill="${col}">${esc(l.text)}</text>`);
          }
          break;
        }
        case "INSERT": case "ACAD_TABLE": {
          const b = blocks.get(str(e, "2")); if (!b) break;
          const ix = num(e, "10"), iy = num(e, "20"), sx = num(e, "41", 1), sy = num(e, "42", 1), r = num(e, "50") * Math.PI / 180;
          const c = Math.cos(r), s = Math.sin(r);
          // local -> parent: translate(-base), scale, rotate, translate(insert)
          const L = [c * sx, s * sx, -s * sy, c * sy, ix - (c * sx * b.base[0] - s * sy * b.base[1]), iy - (s * sx * b.base[0] + c * sy * b.base[1])];
          const N = [M[0] * L[0] + M[2] * L[1], M[1] * L[0] + M[3] * L[1], M[0] * L[2] + M[2] * L[3], M[1] * L[2] + M[3] * L[3], M[0] * L[4] + M[2] * L[5] + M[4], M[1] * L[4] + M[3] * L[5] + M[5]];
          draw(b.ents.filter((x) => x.type !== "ATTDEF"), N); break;
        }
        case "IMAGE": {
          const [x, y] = tp(num(e, "10"), num(e, "20"));
          pxW = num(e, "13"); pxH = num(e, "23");
          const w = Math.hypot(num(e, "11"), num(e, "21")) * pxW * sc, h = Math.hypot(num(e, "12"), num(e, "22")) * pxH * sc;
          if (logo) out.push(`<image href="${logo}" x="${x}" y="${y}" width="${w}" height="${h}" transform="translate(0,${2 * y + h}) scale(1,-1)" preserveAspectRatio="none"/>`);
          else out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#bbb" stroke-dasharray="1,1"/>`);
          break;
        }
        default: break;
      }
    }
  }
  draw(ents, [1, 0, 0, 1, 0, 0]);
  // Paper size from the border insert
  const border = ents.find((e) => e.type === "INSERT" && /^ISO_A\d_SHEET$/.test(str(e, "2")));
  const size = { ISO_A3_SHEET: [420, 297], ISO_A2_SHEET: [594, 420], ISO_A1_SHEET: [841, 594], ISO_A0_SHEET: [1189, 841] }[str(border ?? { g: [] }, "2")] ?? [420, 297];
  const [W, H] = size;
  return {
    width: W, height: H,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm" font-family="Arial, Tahoma, sans-serif">` +
      `<rect width="${W}" height="${H}" fill="#fff"/><g transform="translate(0,${H}) scale(1,-1)" stroke-width="0.25" stroke-linecap="round">${out.join("")}</g></svg>`,
  };
}

/** Open the SVG in a new window sized to the sheet and start the print dialog (choose "Save as PDF"). */
export function printSvg(svg, w, h, title) {
  const win = window.open("", "_blank");
  if (!win) { window.alert("The browser blocked the preview window. Allow pop-ups for this site and try again."); return; }
  win.document.write(`<!DOCTYPE html><html><head><title>${esc(title)}</title><style>@page { size: ${w}mm ${h}mm; margin: 0 } html,body { margin:0 } svg { display:block }</style></head><body>${svg}</body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 400);
}
