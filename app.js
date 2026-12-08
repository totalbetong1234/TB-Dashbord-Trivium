// TB Dashbord v0.4.0 – Trimble Connect prosjekt-extension (egen fane i prosjektmenyen), Total Betong.
// Jåtunparken: bare eksisterende sett – m³ fra modellen, Støpe dato, Avregning og PK-koder. Ingen nye sett.
// Tallene kommer fra øyeblikksbildet TB Planlegging lagrer i nettleseren (samme github.io-adresse), per prosjekt.
// Finnes det ikke, vises tydelig merkede eksempeldata. Ingen data sendes ut av Trimble Connect.

const MENU_CMD = "tb_dashboard";
// Total Betong-farger: oransje = støpt, blå = støpedato satt (planlagt), hvit = bare planlagt periode, grå = uten dato
const STATUS = [
  ["stopt", "Støpt", "#ee7f2d"],
  ["planlagt", "Planlagt støpedato", "#0063a3"],
  ["periode", "Planlagt periode", "#ffffff"],
  ["gjenstar", "Uten dato", "#c9ccd4"],
];
const OUTLINE = "#9aa1a8"; // kant rundt hvite felt
const SCOL = Object.fromEntries(STATUS.map(([k, , c]) => [k, c]));
const SNAME = Object.fromEntries(STATUS.map(([k, n]) => [k, n]));

// Konstruksjonstype: RefCompClass (som TB Betong Jåtunparken), ellers IFC-klasse
const REF_TYPES = [
  ["AHE", "Punktfundamenter"], ["AHF", "Sålefundamenter"], ["ASA", "Søyler"], ["AVA", "Yttervegger"],
  ["AVB", "Innervegger"], ["ABA", "Bjelker"], ["ADA", "Dekker"], ["AOA", "Gulv"],
];
const IFC_TYPES = [
  [/footing|pile/i, "Fundamenter"], [/wall/i, "Vegger"], [/slab|plate/i, "Dekker"],
  [/column/i, "Søyler"], [/beam/i, "Bjelker"], [/stair|ramp/i, "Trapper"],
];
const TYPE_ORDER = [...REF_TYPES.map(([, n]) => n), "Fundamenter", "Vegger", "Trapper"];
// Ikke betong (samme regler som TB Betong Jåtunparken, avklart 2026-11-10)
const NOISE_TYPE = /prefab|steinull|\beps\b|\bxps\b|isolasjon/i;
const STEEL = /^\s*S\d{3}|stål|steel|metal/i;
const STEEL_PROFILE = /\b(K?F?C?HUP|VKR|KKR|RHS|SHS|CHS|HE\s?\d*[ABM]|HE[ABM]|IPE|UNP|UPE|INP|HSQ|L\s?\d+\s?x\s?\d+)/i;

const el = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const natural = (a, b) => String(a).localeCompare(String(b), "no", { numeric: true });
const nf0 = new Intl.NumberFormat("no-NO", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("no-NO", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pad = (n) => String(n).padStart(2, "0");
const DAYS = ["søn", "man", "tir", "ons", "tor", "fre", "lør"];
const MONTHS = ["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "des"];
const NONE = "(tom)";

let api = null, project = null, rows = [], source = "demo", excluded = { n: 0, vol: 0 }, hasTypes = true, hasBilling = false;
let weekData = null, snapInfo = null; // til eksport

// ---------- datoer ----------
function parseDate(v) {
  if (v === undefined || v === null || String(v).trim() === "" || String(v).trim() === "--") return null;
  if (typeof v === "number" || /^\d{9,}$/.test(String(v))) { let n = Number(v); if (n < 1e11) n *= 1000; const d = new Date(n); return isNaN(d) ? null : d; }
  const s = String(v).trim();
  let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s); if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  const t = Date.parse(s); return isNaN(t) ? null : new Date(t);
}
const day0 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mondayOf = (d) => addDays(day0(d), -((d.getDay() || 7) - 1));
const fmtDate = (d) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
const fmtShort = (d) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;
const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const monthName = (k) => { const [y, m] = k.split("-"); return `${MONTHS[+m - 1]} ${y}`; };
function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dd = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - dd);
  const y = t.getUTCFullYear();
  return { y, w: Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7) };
}
const TODAY = () => day0(new Date());

// ---------- data ----------
// Rad: { vol, type, pk, del, ms, cast, pStart, pEnd, status }
function statusOf(cast, pStart, pEnd) {
  const end = new Date(); end.setHours(23, 59, 59, 999);
  if (cast && cast <= end) return "stopt";
  if (cast) return "planlagt";
  if (pStart || pEnd) return "periode";
  return "gjenstar";
}
function typeOf(r) {
  const code = String(r.r || "").trim().toUpperCase();
  if (code) { const hit = REF_TYPES.find(([c]) => code.startsWith(c)); return hit ? hit[1] : `Kode ${code}`; }
  const cls = String(r.c || "");
  if (!cls) return "Uten type";
  const h = IFC_TYPES.find(([re]) => re.test(cls));
  return h ? h[1] : cls.replace(/^Ifc/i, "");
}
// Avregning -> «ÅÅÅÅ-MM». Tåler dato og månedsnavn som i Jåtun: «Feb 26», «Mars 26», «27 Januar».
const MONTH_RE = [/^jan/, /^feb/, /^mar/, /^apr/, /^mai|^may/, /^jun/, /^jul/, /^aug/, /^sep/, /^okt|^oct/, /^nov/, /^des|^dec/];
function billMonth(v) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const s = String(v).trim().toLowerCase();
  const m = /^([a-zæøå]+)\.?\s*(\d{2,4})$/.exec(s) || /^(\d{2,4})\s*([a-zæøå]+)$/.exec(s);
  if (m) {
    const [name, yr] = /^\d/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
    const mi = MONTH_RE.findIndex((re) => re.test(name));
    if (mi >= 0) return `${yr.length === 2 ? "20" + yr : yr}-${pad(mi + 1)}`;
  }
  const d = parseDate(v);
  return d ? monthKey(d) : null;
}
const notConcrete = (r) => NOISE_TYPE.test(r.t || "") || STEEL.test(r.m || "") || STEEL_PROFILE.test(r.t || "");
const txt = (v) => (v === undefined || v === null || String(v).trim() === "" ? NONE : String(v).trim());

function fromSnapshot(s) {
  const role = (r) => (s.fields || []).find((f) => f.role === r);
  const fd = role("del"), fm = role("milestone"), fc = role("cast"), fs = role("planStart"), fe = role("planEnd");
  // PK: egen rolle fra TB Planlegging v1.3, ellers navnet
  const fpk = role("pk") || (s.fields || []).find((f) => /\bpk\b|pk[\s_-]*(kode|koder)|produksjons\s*kode/i.test(f.label));
  const fbill = role("billing") || (s.fields || []).find((f) => /avregning/i.test(f.label));
  hasBilling = !!fbill;
  hasTypes = (s.v || 0) >= 3 || (s.rows || []).some((r) => r.c !== undefined || r.r !== undefined);
  excluded = { n: 0, vol: 0 };
  const out = [];
  for (const r of s.rows || []) {
    if (!(r.vol > 0)) continue;
    if (notConcrete(r)) { excluded.n++; excluded.vol += r.vol; continue; }
    const v = r.v || {};
    const cast = fc ? parseDate(v[fc.fk]) : null;
    const pStart = fs ? parseDate(v[fs.fk]) : null, pEnd = fe ? parseDate(v[fe.fk]) : null;
    out.push({
      vol: r.vol, type: hasTypes ? typeOf(r) : "Uten type", pk: fpk ? txt(v[fpk.fk]) : NONE, del: fd ? txt(v[fd.fk]) : NONE,
      ms: fm ? parseDate(v[fm.fk]) : null, cast, pStart, pEnd, status: statusOf(cast, pStart, pEnd),
      bill: fbill ? billMonth(v[fbill.fk]) : null, billRaw: fbill ? txt(v[fbill.fk]) : NONE, tname: r.t || "",
    });
  }
  return out;
}
// Eksempeldata (fast, ikke tilfeldig mellom visninger) – bare for å vurdere oppsettet
function demoRows() {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const t = TODAY(), out = [];
  const types = ["Punktfundamenter", "Sålefundamenter", "Søyler", "Yttervegger", "Innervegger", "Dekker"];
  for (let et = 0; et < 6; et++) {
    const pStart = addDays(mondayOf(t), (et - 3) * 21), pEnd = addDays(pStart, 18);
    for (let i = 0; i < 40; i++) {
      const type = et === 0 ? types[i % 2] : types[2 + (i % 4)];
      const vol = Math.round((0.5 + rnd() * (type === "Dekker" ? 14 : 4)) * 10) / 10;
      const castD = addDays(pStart, Math.round(rnd() * 20));
      const cast = et < 3 || (et === 3 && rnd() > 0.4) ? castD : (et === 4 && rnd() > 0.5 ? castD : null);
      const hasPlan = et < 5;
      out.push({ vol, type, pk: `PK ${pad(1 + (i % 4))}`, del: `Etasje ${et}`, ms: null, cast, pStart: hasPlan ? pStart : null, pEnd: hasPlan ? pEnd : null, status: statusOf(cast, hasPlan ? pStart : null, hasPlan ? pEnd : null) });
    }
  }
  for (const r of out) r.bill = r.cast && r.status === "stopt" ? monthKey(addDays(r.cast, 10)) : null; // eksempel: avregnet måneden etter
  excluded = { n: 0, vol: 0 }; hasTypes = true; hasBilling = true;
  return out;
}
function cacheGet(k) { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch (_) { return null; } }

// Alle øyeblikksbilder TB Planlegging har lagret i denne nettleseren
function snapshotKeys() {
  try { return Object.keys(localStorage).filter((k) => /^tcp1:snapshot(:|$)/.test(k)); } catch (_) { return []; }
}
function findSnapshot() {
  const pid = project && project.id, pname = project && project.name;
  let s = (pid && cacheGet("tcp1:snapshot:" + pid)) || null;
  if (s) return s;
  // Reserve: samme prosjektnavn (hvis id-formatet skulle avvike mellom 3D-visningen og prosjektmenyen)
  if (pname) for (const k of snapshotKeys()) { const x = cacheGet(k); if (x && x.projectName && x.projectName === pname) return x; }
  return cacheGet("tcp1:snapshot");
}
function renderDiag() {
  const lines = [];
  let total = 0, tb = 0;
  try { for (const k of Object.keys(localStorage)) { const n = (localStorage.getItem(k) || "").length; total += n; if (/^(tc|tb)/.test(k)) tb += n; } } catch (e) { lines.push("Nettleserlageret kan ikke leses: " + (e.message || e)); }
  lines.push(`Dashbordet ser prosjekt: ${project ? `${project.name || "?"} (id ${project.id || "?"})` : "ingen prosjektinfo (åpnet utenfor Trimble?)"}`);
  const keys = snapshotKeys();
  if (!keys.length) {
    lines.push("Fant INGEN tall fra TB Planlegging i denne nettleseren.");
    lines.push("→ Står det «Dashbord-tall lagret» i TB Planlegging (under «Oppdater verdier»), holder nettleseren 3D-visningen og prosjektmenyen adskilt. Send dette til Claude.");
    lines.push("→ Står det «kunne IKKE lagres», er lageret fullt.");
  } else {
    lines.push("Lagrede tall fra TB Planlegging:");
    for (const k of keys) {
      const x = cacheGet(k) || {};
      const at = x.savedAt ? new Date(x.savedAt) : null;
      lines.push(`  • ${x.projectName || "?"} (id ${x.projectId || "–"}) · ${(x.rows || []).length} elementer · format v${x.v || 1} · ${at ? fmtDate(at) + " kl. " + pad(at.getHours()) + ":" + pad(at.getMinutes()) : "?"} · ${Math.round((localStorage.getItem(k) || "").length / 1024)} kB`);
    }
  }
  lines.push(`Lager brukt: ${Math.round(total / 1024)} kB totalt, ${Math.round(tb / 1024)} kB av TB-panelene (grense ca. 5 000 kB).`);
  el("diagOut").textContent = lines.join("\n");
}

function loadData() {
  const pid = project && project.id;
  const s = findSnapshot();
  const notice = el("notice");
  notice.hidden = true;
  const notes = [];
  if (s && s.rows && s.rows.length && !(pid && s.projectId && s.projectId !== pid && s.projectName !== (project && project.name))) {
    source = "live"; rows = fromSnapshot(s); snapInfo = { savedAt: s.savedAt, projectName: s.projectName };
    const at = new Date(s.savedAt);
    el("sub").textContent = `${project && project.name ? project.name + " · " : ""}Tall fra TB Planlegging ${fmtDate(at)} kl. ${pad(at.getHours())}:${pad(at.getMinutes())}`;
    if (!hasTypes) notes.push("Konstruksjonstyper mangler: åpne <b>TB Planlegging v1.3</b> i 3D-visningen og trykk «Oppdater verdier».");
  } else {
    source = "demo"; rows = demoRows(); snapInfo = null;
    notes.push(s && s.rows && s.rows.length
      ? `Lagrede tall gjelder et annet prosjekt (${esc(s.projectName || s.projectId)}). Åpne <b>TB Planlegging</b> i 3D-visningen i dette prosjektet. Viser <b>eksempeldata</b>.`
      : `Ingen tall fra modellen ennå. Åpne <b>TB Planlegging</b> i 3D-visningen én gang (samme nettleser), og trykk «Oppdater» her. Til da vises <b>eksempeldata</b>. Se <b>Diagnose</b> nederst hvis det ikke hjelper.`);
    try { el("diagBox").open = true; } catch (_) { /* valgfritt */ }
    el("sub").textContent = `${project && project.name ? project.name + " · " : ""}Eksempeldata – ikke prosjektets tall`;
  }
  if (notes.length) { notice.hidden = false; notice.innerHTML = notes.join("<br>"); }
  el("srcBadge").textContent = source === "live" ? "Tall fra modellen" : "Eksempeldata";
  el("srcBadge").classList.toggle("live", source === "live");
}

// ---------- felles visning ----------
const sum = (rs) => rs.reduce((a, r) => a + r.vol, 0);
const swatch = (c) => `<i class="sw" style="background:${c}${c === "#ffffff" ? `;box-shadow:inset 0 0 0 1px ${OUTLINE}` : ""}"></i>`;
function legendHtml(keys, withCap = false) {
  return STATUS.filter(([k]) => keys.includes(k)).map(([, n, c]) => `<span>${swatch(c)}${n}</span>`).join("") + (withCap ? `<span><i class="dash"></i>Kapasitet</span>` : "");
}
function groupBy(rs, fn) { const m = new Map(); for (const r of rs) { const k = fn(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; }
// Liggende stolpe med statusdeler
function hbar(rs) {
  return `<span class="hbar">${STATUS.map(([k, , c]) => [c, sum(rs.filter((r) => r.status === k))]).filter(([, v]) => v > 0)
    .map(([c, v]) => `<i style="flex:${v};background:${c}${c === "#ffffff" ? `;box-shadow:inset 0 0 0 1px ${OUTLINE}` : ""}"></i>`).join("")}</span>`;
}
const partsTitle = (name, rs) => `${name}: ` + STATUS.map(([k, n]) => `${n} ${nf1.format(sum(rs.filter((r) => r.status === k)))} m³`).join(" · ");

function renderKpis() {
  const tot = sum(rows), t = TODAY(), t14 = addDays(t, 14);
  const pct = (v) => (tot > 0 ? Math.round((v / tot) * 100) : 0);
  const by = (k) => rows.filter((r) => r.status === k);
  const cast = by("stopt"), pl = by("planlagt"), per = by("periode"), none = by("gjenstar");
  const next = pl.filter((r) => r.cast >= t && r.cast <= t14);
  el("kTotal").innerHTML = `${nf0.format(tot)} <small>m³</small>`;
  el("kTotalF").textContent = `${rows.length} elementer` + (excluded.n ? ` · ${excluded.n} stål/isolasjon holdt utenfor` : "");
  el("kCast").innerHTML = `${nf0.format(sum(cast))} <small>m³ · ${pct(sum(cast))} %</small>`;
  el("kCastF").innerHTML = `${swatch(SCOL.stopt)}${cast.length} elementer`;
  el("kPlan").innerHTML = `${nf0.format(sum(pl))} <small>m³</small>`;
  el("kPlanF").innerHTML = `${swatch(SCOL.planlagt)}${nf0.format(sum(next))} m³ neste 14 dager`;
  if (per.length) {
    el("kPerL").textContent = "Bare planlagt periode";
    el("kPer").innerHTML = `${nf0.format(sum(per))} <small>m³</small>`;
    el("kPerF").innerHTML = `${swatch(SCOL.periode)}bare periode · ${swatch(SCOL.gjenstar)}${nf0.format(sum(none))} m³ uten dato`;
  } else { // prosjekt uten planlagte perioder (f.eks. Jåtunparken)
    el("kPerL").textContent = "Uten støpedato";
    el("kPer").innerHTML = `${nf0.format(sum(none))} <small>m³ · ${pct(sum(none))} %</small>`;
    el("kPerF").innerHTML = `${swatch(SCOL.gjenstar)}${none.length} elementer`;
  }
}

// ---------- uker ----------
function renderWeeks() {
  const t = TODAY(), start = addDays(mondayOf(t), -28), N = 16, WEEK = 7 * 864e5;
  const weeks = Array.from({ length: N }, (_, i) => { const mon = addDays(start, i * 7); return { mon, ...isoWeek(mon), v: { stopt: 0, planlagt: 0, periode: 0 }, n: 0 }; });
  const idx = (d) => Math.floor((day0(d) - start) / WEEK + 0.01);
  let outside = 0;
  for (const r of rows) {
    if (r.status === "stopt" || r.status === "planlagt") {
      const i = idx(r.cast);
      if (i < 0 || i >= N) { outside += r.vol; continue; }
      weeks[i].v[r.status] += r.vol; weeks[i].n++;
    } else if (r.status === "periode") {
      // Volumet fordeles jevnt på dagene i planlagt periode
      let a = day0(r.pStart || r.pEnd), b = day0(r.pEnd || r.pStart);
      if (b < a) [a, b] = [b, a];
      const days = Math.min(400, Math.round((b - a) / 864e5) + 1), per = r.vol / days;
      for (let d = 0; d < days; d++) {
        const i = idx(addDays(a, d));
        if (i < 0 || i >= N) outside += per; else weeks[i].v.periode += per;
      }
    }
  }
  weekData = { weeks, outside };
  const cap = Number(el("cap").value) || 0;
  el("wkLegend").innerHTML = legendHtml(["stopt", "planlagt", "periode"], cap > 0);
  const keys = ["stopt", "planlagt", "periode"];
  const totals = weeks.map((w) => keys.reduce((a, k) => a + w.v[k], 0));
  const maxV = Math.max(cap, ...totals, 1);
  const step = niceStep(maxV / 4), top = Math.ceil(maxV / step) * step;
  const W = 760, H = 240, L = 44, R = 8, T = 10, B = 34;
  const cw = (W - L - R) / N, bw = Math.min(28, cw * 0.62);
  const y = (v) => T + (H - T - B) * (1 - v / top);
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Betong per uke">`;
  for (let v = 0; v <= top + 1e-9; v += step) {
    svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? "#c9ccd4" : "#eceef2"}" stroke-width="1"/>`;
    svg += `<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#6a6e79">${nf0.format(v)}</text>`;
  }
  const nowW = isoWeek(t);
  weeks.forEach((w, i) => {
    const x = L + i * cw + (cw - bw) / 2;
    const segs = keys.map((k) => [k, w.v[k]]).filter(([, v]) => v > 0.05);
    let base = 0;
    segs.forEach(([k, v], si) => {
      const y1 = y(base + v), y0 = y(base), isTop = si === segs.length - 1;
      const h = Math.max(0.5, y0 - y1 - (isTop ? 0 : 2)); // 2 px luft mellom deler
      const stroke = k === "periode" ? ` stroke="${OUTLINE}" stroke-width="1"` : "";
      svg += isTop
        ? `<path d="${roundTop(x, y1, bw, h, 4)}" fill="${SCOL[k]}"${stroke}/>`
        : `<rect x="${x}" y="${y1 + 2}" width="${bw}" height="${h}" fill="${SCOL[k]}"${stroke}/>`;
      base += v;
    });
    const isNow = w.w === nowW.w && w.y === nowW.y;
    svg += `<text x="${x + bw / 2}" y="${H - B + 14}" text-anchor="middle" font-size="10" fill="${isNow ? "#252a2e" : "#6a6e79"}" font-weight="${isNow ? 700 : 400}">${w.w}</text>`;
    if (i === 0 || w.mon.getDate() <= 7) svg += `<text x="${x + bw / 2}" y="${H - B + 27}" text-anchor="middle" font-size="9" fill="#9aa1a8">${fmtShort(w.mon)}</text>`;
    svg += `<rect class="hit" data-i="${i}" x="${L + i * cw}" y="${T}" width="${cw}" height="${H - T - B}" fill="transparent"/>`;
  });
  if (cap > 0) svg += `<line x1="${L}" x2="${W - R}" y1="${y(cap)}" y2="${y(cap)}" stroke="#464b52" stroke-width="2" stroke-dasharray="6 4"/>`;
  svg += `<text x="${L - 6}" y="${H - B + 14}" text-anchor="end" font-size="10" fill="#9aa1a8">Uke</text></svg>`;
  const wrap = el("wkWrap");
  wrap.innerHTML = svg + `<div class="tip" id="tip" hidden></div>` +
    (outside > 0.05 ? `<div class="empty">${nf1.format(outside)} m³ har dato utenfor de viste ukene.</div>` : "");
  const tip = el("tip");
  wrap.querySelectorAll(".hit").forEach((r) => {
    r.addEventListener("mousemove", (e) => {
      const w = weeks[+r.dataset.i], tot = keys.reduce((a, k) => a + w.v[k], 0);
      tip.innerHTML = `<b>Uke ${w.w} (${w.y})</b> · fra ${fmtShort(w.mon)}<br>` +
        STATUS.filter(([k]) => keys.includes(k)).map(([k, n, c]) => `<div class="r"><span>${swatch(c)} ${n}</span><span>${nf1.format(w.v[k])} m³</span></div>`).join("") +
        `<div class="r"><span>Sum</span><span><b>${nf1.format(tot)} m³</b></span></div>` +
        (cap > 0 ? `<div class="r"><span>Kapasitet</span><span>${nf1.format(cap)} m³</span></div>` : "");
      tip.hidden = false;
      const b = wrap.getBoundingClientRect();
      let lx = e.clientX - b.left + 12; if (lx + 210 > b.width) lx = e.clientX - b.left - 220;
      tip.style.left = lx + "px"; tip.style.top = Math.max(0, e.clientY - b.top - 20) + "px";
    });
    r.addEventListener("mouseleave", () => { tip.hidden = true; });
  });
  el("wkTable").innerHTML = `<table><tr><th>Uke</th><th>Fra</th>${STATUS.filter(([k]) => keys.includes(k)).map(([, n]) => `<th class="num">${n}</th>`).join("")}<th class="num">Sum m³</th></tr>` +
    weeks.map((w, i) => `<tr class="${w.w === nowW.w && w.y === nowW.y ? "now" : ""}"><td>${w.w}</td><td>${fmtShort(w.mon)}</td>${keys.map((k) => `<td class="num">${nf1.format(w.v[k])}</td>`).join("")}<td class="num">${nf1.format(totals[i])}</td></tr>`).join("") + `</table>`;
}
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-9))));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
function roundTop(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

// ---------- neste støp ----------
function renderNext() {
  const t = TODAY(), t14 = addDays(t, 14);
  const up = rows.filter((r) => r.status === "planlagt" && r.cast >= t && r.cast <= t14);
  const days = [...groupBy(up, (r) => day0(r.cast).getTime())].sort((a, b) => a[0] - b[0]);
  el("nextList").innerHTML = days.length
    ? `<table><tr><th>Dag</th><th>Hva</th><th class="num">Stk</th><th class="num">m³</th></tr>` +
      days.map(([k, rs]) => { const d = new Date(k); return `<tr><td>${DAYS[d.getDay()]} ${fmtShort(d)}</td><td>${esc([...new Set(rs.map((r) => r.type))].sort(natural).join(", "))}</td><td class="num">${rs.length}</td><td class="num">${nf1.format(sum(rs))}</td></tr>`; }).join("") + `</table>`
    : `<div class="empty">Ingen støpedatoer de neste 14 dagene.</div>`;
}

// ---------- per konstruksjonstype ----------
function renderTypes() {
  el("typeLegend").innerHTML = legendHtml(["stopt", "planlagt", "periode", "gjenstar"]);
  const by = groupBy(rows, (r) => r.type);
  const ord = (n) => { const i = TYPE_ORDER.indexOf(n); return i < 0 ? 99 : i; };
  const types = [...by.keys()].sort((a, b) => ord(a) - ord(b) || natural(a, b));
  el("typeList").innerHTML = types.map((ty) => {
    const rs = by.get(ty), c = rs.filter((r) => r.status === "stopt");
    return `<div class="prow wide" title="${esc(partsTitle(ty, rs))}"><span class="name">${esc(ty)}</span>${hbar(rs)}` +
      `<span class="pct"><b>${c.length}</b> av ${rs.length} stk · ${nf0.format(sum(c))} av ${nf0.format(sum(rs))} m³</span></div>`;
  }).join("") || `<div class="empty">Ingen konstruksjoner funnet.</div>`;
}

// ---------- per PK-kode ----------
function pkKeys() { return [...new Set(rows.map((r) => r.pk))].sort((a, b) => (a === NONE) - (b === NONE) || natural(a, b)); }
function renderPk() {
  el("pkLegend").innerHTML = legendHtml(["stopt", "planlagt", "periode", "gjenstar"]);
  const by = groupBy(rows, (r) => r.pk);
  el("pkList").innerHTML = pkKeys().map((pk) => {
    const rs = by.get(pk), tot = sum(rs), c = sum(rs.filter((r) => r.status === "stopt"));
    return `<div class="prow wide" title="${esc(partsTitle(pk, rs))}"><span class="name">${esc(pk === NONE ? "Uten PK-kode" : pk)}</span>${hbar(rs)}` +
      `<span class="pct">${nf0.format(c)} av ${nf0.format(tot)} m³ · ${tot > 0 ? Math.round((c / tot) * 100) : 0} %</span></div>`;
  }).join("") || `<div class="empty">Ingen PK-koder registrert.</div>`;
}

// ---------- støpt per måned per PK (grunnlag for avregning) ----------
let monthTable = null;
function renderMonths() {
  // Grunnlag: feltet Avregning (måned) hvis prosjektet har det, ellers måneden i Støpe dato
  // Krister 2026-12-01: bare Støpe dato – det som er støpt i hver måned (Avregning-feltet brukes ikke)
  const sel = el("monthBasis");
  sel.value = "cast";
  const byBill = false;
  const monthOf = (r) => (byBill ? r.bill : monthKey(r.cast));
  const cast = byBill ? rows.filter((r) => r.bill) : rows.filter((r) => r.status === "stopt");
  el("monthDesc").textContent = byBill
    ? "m³ etter feltet Avregning – grunnlag for avregning."
    : "m³ støpt per måned etter Støpe dato (til og med i dag), fordelt på PK-kode.";
  const missing = byBill ? rows.filter((r) => r.status === "stopt" && !r.bill) : [];
  el("monthNote").textContent = missing.length ? `${nf1.format(sum(missing))} m³ (${missing.length} stk) er støpt, men har ikke Avregning.` : "";
  const pks = [...new Set(cast.map((r) => r.pk))].sort((a, b) => (a === NONE) - (b === NONE) || natural(a, b));
  const months = [...new Set(cast.map(monthOf))].sort().reverse();
  const cell = new Map();
  for (const r of cast) { const k = monthOf(r) + "|" + r.pk; cell.set(k, (cell.get(k) || 0) + r.vol); }
  monthTable = { pks, months, cell };
  if (!months.length) { el("monthTable").innerHTML = `<div class="empty">${byBill ? "Ingen elementer har Avregning ennå." : "Ingenting støpt ennå."}</div>`; return; }
  const pkName = (p) => (p === NONE ? "Uten PK" : p);
  const colSum = (p) => months.reduce((a, m) => a + (cell.get(m + "|" + p) || 0), 0);
  el("monthTable").innerHTML = `<div class="tscroll"><table><tr><th>Måned</th>${pks.map((p) => `<th class="num">${esc(pkName(p))}</th>`).join("")}<th class="num">Sum m³</th></tr>` +
    months.map((m) => `<tr><td>${monthName(m)}</td>${pks.map((p) => { const v = cell.get(m + "|" + p) || 0; return `<td class="num">${v ? nf1.format(v) : "–"}</td>`; }).join("")}` +
      `<td class="num"><b>${nf1.format(pks.reduce((a, p) => a + (cell.get(m + "|" + p) || 0), 0))}</b></td></tr>`).join("") +
    `<tr class="sum"><td>Sum</td>${pks.map((p) => `<td class="num">${nf1.format(colSum(p))}</td>`).join("")}<td class="num">${nf1.format(sum(cast))}</td></tr></table></div>`;
}
function renderPvaCard() {
  const has = rows.some((r) => r.pStart || r.pEnd);
  el("pvaCard").hidden = !has; // vises når prosjektet har planlagt start/slutt
  if (has) renderPlanVsActual();
}
function downloadMonthsCsv() {
  if (!monthTable || !monthTable.months.length) return;
  const { pks, months, cell } = monthTable;
  const n = (v) => (Math.round(v * 10) / 10).toString().replace(".", ",");
  const lines = [["Måned", ...pks.map((p) => (p === NONE ? "Uten PK" : p)), "Sum m³"].join(";")];
  for (const m of [...months].reverse()) {
    const vals = pks.map((p) => cell.get(m + "|" + p) || 0);
    lines.push([m, ...vals.map(n), n(vals.reduce((a, b) => a + b, 0))].join(";"));
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = `Stopt_per_maned_per_PK_${(project && project.name) || "prosjekt"}_${new Date().toISOString().slice(0, 10)}.csv`.replace(/[\\/:*?"<>|]/g, "");
  document.body.appendChild(a); a.click(); a.remove();
}

// ---------- plan mot faktisk ----------
function renderPlanVsActual() {
  const planned = rows.filter((r) => r.pStart || r.pEnd);
  if (!planned.length) { el("pvaList").innerHTML = `<div class="empty">Ingen Planlagt start/slutt ennå. Marker en etasje i 3D og sett datoene i TB Planlegging (settet «temp-TB Planlegging»).</div>`; return; }
  const t = TODAY();
  const keyOf = (r) => `${r.pStart ? day0(r.pStart).getTime() : ""}|${r.pEnd ? day0(r.pEnd).getTime() : ""}|${r.del}`;
  const groups = [...groupBy(planned, keyOf).values()].sort((a, b) => ((a[0].pStart || a[0].pEnd) - (b[0].pStart || b[0].pEnd)) || natural(a[0].del, b[0].del));
  el("pvaList").innerHTML = `<div class="tscroll"><table><tr><th>Planlagt</th><th>Hva</th><th class="num">m³</th><th class="num">Støpt</th><th>Siste støp</th><th>Mot plan</th></tr>` +
    groups.map((rs) => {
      const r0 = rs[0], tot = sum(rs), cast = rs.filter((r) => r.status === "stopt");
      const pct = tot > 0 ? Math.round((sum(cast) / tot) * 100) : 0;
      const last = cast.length ? new Date(Math.max(...cast.map((r) => r.cast.getTime()))) : null;
      const end = r0.pEnd ? day0(r0.pEnd) : null, startD = r0.pStart ? day0(r0.pStart) : null;
      let state;
      if (cast.length === rs.length && end) {
        const late = Math.round((day0(last) - end) / 864e5);
        state = late <= 0 ? `<span class="ok">✔ Ferdig i tide</span>` : `<span class="late">⚠ Ferdig ${late} d etter plan</span>`;
      } else if (end && t > end) state = `<span class="late">⚠ ${Math.round((t - end) / 864e5)} d over plan, ${100 - pct} % igjen</span>`;
      else if (startD && t < startD && !cast.length) state = `<span class="muted">Ikke startet</span>`;
      else state = `<span>Pågår</span>`;
      const what = r0.del !== NONE ? r0.del : [...new Set(rs.map((r) => r.type))].sort(natural).join(", ");
      return `<tr><td>${startD ? fmtShort(startD) : "?"}–${end ? fmtShort(end) : "?"}</td><td>${esc(what)}</td><td class="num">${nf1.format(tot)}</td><td class="num">${pct} %</td><td>${last ? fmtShort(last) : "–"}</td><td>${state}</td></tr>`;
    }).join("") + `</table></div>`;
}

// ---------- per Konstruksjons del / milepæler (vises bare når feltene har verdier) ----------
function renderDel() {
  const has = rows.some((r) => r.del !== NONE);
  el("delCard").hidden = !has;
  if (!has) return;
  el("delLegend").innerHTML = legendHtml(["stopt", "planlagt", "periode", "gjenstar"]);
  const by = groupBy(rows, (r) => r.del);
  const dels = [...by.keys()].sort((a, b) => (a === NONE) - (b === NONE) || natural(a, b));
  el("delList").innerHTML = dels.map((d) => {
    const rs = by.get(d), tot = sum(rs), c = sum(rs.filter((r) => r.status === "stopt"));
    return `<div class="prow wide" title="${esc(partsTitle(d, rs))}"><span class="name">${esc(d)}</span>${hbar(rs)}<span class="pct">${tot > 0 ? Math.round((c / tot) * 100) : 0} % · ${nf0.format(tot)} m³</span></div>`;
  }).join("");
}
function renderMilestones() {
  const by = groupBy(rows.filter((r) => r.ms), (r) => day0(r.ms).getTime());
  el("msCard").hidden = !by.size;
  if (!by.size) return;
  const t = TODAY().getTime();
  el("msList").innerHTML = `<table><tr><th>Milepæl</th><th class="num">Stk</th><th class="num">m³</th><th class="num">Støpt</th></tr>` +
    [...by.entries()].sort((a, b) => a[0] - b[0]).map(([k, rs]) => {
      const tot = sum(rs), c = sum(rs.filter((r) => r.status === "stopt")), days = Math.round((k - t) / 864e5);
      const when = days === 0 ? "i dag" : days > 0 ? `om ${days} d` : `${-days} d siden`;
      return `<tr class="${k < t ? "past" : ""}"><td>${fmtDate(new Date(k))} <span class="muted">(${when})</span></td><td class="num">${rs.length}</td><td class="num">${nf1.format(tot)}</td><td class="num">${tot > 0 ? Math.round((c / tot) * 100) : 0} %</td></tr>`;
    }).join("") + `</table>`;
}

function renderAll() {
  loadData();
  renderKpis(); renderWeeks(); renderNext(); renderTypes(); renderPk(); renderMonths(); renderPvaCard(); renderDel(); renderMilestones();
  renderDiag();
}

// ---------- eksport: Excel og PDF ----------
// Bibliotekene hentes først når knappen trykkes (cdnjs, faste versjoner).
const LIBS = {
  xlsx: "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
  h2c: "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js",
  jspdf: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
};
const loaded = {};
function loadScript(url) {
  if (!loaded[url]) loaded[url] = new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = url; s.onload = res; s.onerror = () => { delete loaded[url]; rej(new Error("Fikk ikke lastet " + url.split("/").slice(-3, -1).join(" "))); };
    document.head.appendChild(s);
  });
  return loaded[url];
}
function exportBase() {
  const name = (project && project.name) || (snapInfo && snapInfo.projectName) || "Prosjekt";
  const d = new Date();
  return `${name}_Dashbord_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${source === "demo" ? "_EKSEMPELDATA" : ""}`.replace(/[\\/:*?"<>|]/g, "");
}
function setExportInfo(t) { el("exportInfo").textContent = t; }
const r1 = (v) => Math.round(v * 10) / 10;
const xDate = (d) => (d ? fmtDate(d) : "");

// Tabeller som rader (første rad = overskrift) – brukes av Excel
function exportSheets() {
  const now = new Date(), tot = sum(rows), t = TODAY();
  const by = (k) => rows.filter((r) => r.status === k);
  const pct = (v) => (tot > 0 ? Math.round((v / tot) * 1000) / 10 : 0);
  const sheets = [];
  sheets.push(["Oppsummering", [
    ["TB Dashbord – rapport"], [],
    ["Prosjekt", (project && project.name) || (snapInfo && snapInfo.projectName) || ""],
    ["Eksportert", `${fmtDate(now)} kl. ${pad(now.getHours())}:${pad(now.getMinutes())}`],
    ["Tall fra", source === "live" && snapInfo ? `TB Planlegging ${fmtDate(new Date(snapInfo.savedAt))} kl. ${pad(new Date(snapInfo.savedAt).getHours())}:${pad(new Date(snapInfo.savedAt).getMinutes())}` : "EKSEMPELDATA – ikke prosjektets tall"],
    [],
    ["Nøkkeltall", "m³", "%", "Stk"],
    ["Betong totalt", r1(tot), 100, rows.length],
    ["Støpt", r1(sum(by("stopt"))), pct(sum(by("stopt"))), by("stopt").length],
    ["Planlagt støpedato", r1(sum(by("planlagt"))), pct(sum(by("planlagt"))), by("planlagt").length],
    ["Bare planlagt periode", r1(sum(by("periode"))), pct(sum(by("periode"))), by("periode").length],
    ["Uten dato", r1(sum(by("gjenstar"))), pct(sum(by("gjenstar"))), by("gjenstar").length],
    ...(excluded.n ? [["Holdt utenfor (stål/isolasjon)", r1(excluded.vol), "", excluded.n]] : []),
    [], ["Støpt = Støpe dato til og med i dag. Planlagt støpedato = Støpe dato fram i tid. Stål og isolasjon er ikke med i betongtallene."],
  ]]);
  if (weekData) sheets.push(["Per uke", [
    ["Uke", "År", "Fra (mandag)", "Støpt m³", "Planlagt støpedato m³", "Planlagt periode m³", "Sum m³"],
    ...weekData.weeks.map((w) => [w.w, w.y, xDate(w.mon), r1(w.v.stopt), r1(w.v.planlagt), r1(w.v.periode), r1(w.v.stopt + w.v.planlagt + w.v.periode)]),
  ]]);
  const statRow = (name, rs) => {
    const s = (k) => rs.filter((r) => r.status === k);
    return [name, rs.length, s("stopt").length, r1(sum(rs)), r1(sum(s("stopt"))), r1(sum(s("planlagt"))), r1(sum(s("periode"))), r1(sum(s("gjenstar"))), sum(rs) > 0 ? Math.round((sum(s("stopt")) / sum(rs)) * 1000) / 10 : 0];
  };
  const head = (first) => [first, "Stk totalt", "Stk støpt", "m³ totalt", "m³ støpt", "m³ planlagt støpedato", "m³ planlagt periode", "m³ uten dato", "% støpt"];
  const ord = (n) => { const i = TYPE_ORDER.indexOf(n); return i < 0 ? 99 : i; };
  const byType = groupBy(rows, (r) => r.type);
  sheets.push(["Per konstruksjon", [head("Konstruksjon"), ...[...byType.keys()].sort((a, b) => ord(a) - ord(b) || natural(a, b)).map((k) => statRow(k, byType.get(k))), statRow("Sum", rows)]]);
  const byPk = groupBy(rows, (r) => r.pk);
  sheets.push(["Per PK-kode", [head("PK-kode"), ...pkKeys().map((k) => statRow(k === NONE ? "Uten PK-kode" : k, byPk.get(k))), statRow("Sum", rows)]]);
  if (monthTable && monthTable.months.length) {
    const { pks, months, cell } = monthTable;
    sheets.push(["Støpt per måned", [
      ["m³ støpt per måned etter Støpe dato, fordelt på PK-kode"], [],
      ["Måned", ...pks.map((p) => (p === NONE ? "Uten PK" : p)), "Sum m³"],
      ...[...months].reverse().map((m) => { const vals = pks.map((p) => r1(cell.get(m + "|" + p) || 0)); return [monthName(m), ...vals, r1(vals.reduce((a, b) => a + b, 0))]; }),
      ["Sum", ...pks.map((p) => r1(months.reduce((a, m) => a + (cell.get(m + "|" + p) || 0), 0))), r1(months.reduce((a, m) => a + pks.reduce((b, p) => b + (cell.get(m + "|" + p) || 0), 0), 0))],
    ]]);
  }
  const t14 = addDays(t, 14);
  const next = rows.filter((r) => r.status === "planlagt" && r.cast >= t && r.cast <= t14).sort((a, b) => a.cast - b.cast);
  sheets.push(["Neste støp", [["Dato", "Konstruksjon", "PK-kode", "m³"], ...next.map((r) => [xDate(r.cast), r.type, r.pk === NONE ? "" : r.pk, r1(r.vol)])]]);
  sheets.push(["Elementer", [
    ["Konstruksjon", "Type (modell)", "PK-kode", "Status", "Støpe dato", "Avregning", "Planlagt start", "Planlagt slutt", "m³"],
    ...rows.map((r) => [r.type, r.tname || "", r.pk === NONE ? "" : r.pk, SNAME[r.status], xDate(r.cast), r.billRaw && r.billRaw !== NONE ? r.billRaw : "", xDate(r.pStart), xDate(r.pEnd), Math.round(r.vol * 1000) / 1000]),
  ]]);
  return sheets;
}
async function exportExcel() {
  const b = el("xlsxBtn"); b.disabled = true; setExportInfo("Lager Excel …");
  try {
    await loadScript(LIBS.xlsx);
    const wb = XLSX.utils.book_new();
    for (const [name, aoa] of exportSheets()) {
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      // Kolonnebredder etter innhold
      const w = []; aoa.forEach((row) => row.forEach((c, i) => { w[i] = Math.min(45, Math.max(w[i] || 8, String(c ?? "").length + 2)); }));
      ws["!cols"] = w.map((wch) => ({ wch }));
      XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
    }
    XLSX.writeFile(wb, exportBase() + ".xlsx");
    setExportInfo("Excel lastet ned.");
  } catch (e) { setExportInfo("Excel feilet: " + (e.message || e)); }
  finally { b.disabled = false; }
}
async function exportPdf() {
  const b = el("pdfBtn"); b.disabled = true; setExportInfo("Lager PDF …");
  const root = el("report");
  try {
    await loadScript(LIBS.h2c); await loadScript(LIBS.jspdf);
    document.body.classList.add("exporting");
    el("printStamp").textContent = `Eksportert ${fmtDate(new Date())} kl. ${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`;
    const canvas = await html2canvas(root, { scale: 2, backgroundColor: "#f3f4f7", ignoreElements: (n) => n.classList && n.classList.contains("noprint") });
    const pdf = new window.jspdf.jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
    const M = 10, PW = 210 - 2 * M, PH = 297 - 2 * M;
    const pxPerMm = canvas.width / PW, pageH = Math.floor(PH * pxPerMm), k = canvas.width / root.offsetWidth;
    // Sideskift bare mellom kort
    const top0 = root.getBoundingClientRect().top;
    const cuts = [...root.querySelectorAll("header, .card:not(.noprint)")].map((n) => Math.round((n.getBoundingClientRect().bottom - top0 + 6) * k)).sort((a, b) => a - b);
    let y = 0, page = 0;
    while (y < canvas.height - 2) {
      let end = Math.min(canvas.height, y + pageH);
      if (end < canvas.height) { const c = cuts.filter((v) => v > y + 50 && v <= end); if (c.length) end = c[c.length - 1]; }
      const part = document.createElement("canvas"); part.width = canvas.width; part.height = end - y;
      part.getContext("2d").drawImage(canvas, 0, y, canvas.width, end - y, 0, 0, canvas.width, end - y);
      if (page++) pdf.addPage();
      pdf.addImage(part.toDataURL("image/jpeg", 0.92), "JPEG", M, M, PW, (end - y) / pxPerMm);
      pdf.setFontSize(8); pdf.setTextColor(120); pdf.text(`Side ${page}`, 210 - M, 297 - 4, { align: "right" });
      y = end;
    }
    pdf.save(exportBase() + ".pdf");
    setExportInfo(`PDF lastet ned (${page} side${page > 1 ? "r" : ""}).`);
  } catch (e) { setExportInfo("PDF feilet: " + (e.message || e)); }
  finally { document.body.classList.remove("exporting"); b.disabled = false; }
}

// ---------- oppstart ----------
async function init() {
  try { const c = localStorage.getItem("tbd:cap"); if (c) el("cap").value = c; } catch (_) { /* ingen lagring */ }
  el("cap").addEventListener("input", () => { try { localStorage.setItem("tbd:cap", el("cap").value); } catch (_) { /* ingen lagring */ } renderWeeks(); });
  el("reload").addEventListener("click", renderAll);
  el("csvBtn").addEventListener("click", downloadMonthsCsv);
  el("xlsxBtn").addEventListener("click", exportExcel);
  el("pdfBtn").addEventListener("click", exportPdf);
  el("monthBasis").addEventListener("change", () => { el("monthBasis").dataset.touched = "1"; renderMonths(); });
  if (typeof TrimbleConnectWorkspace !== "undefined" && window.parent !== window) {
    try {
      api = await TrimbleConnectWorkspace.connect(window.parent, (event) => {
        if (event === "extension.command") renderAll(); // menyvalget klikket
      }, 30000);
      await api.ui.setMenu({ title: "Dashbord", icon: new URL("icon.svg", location.href).href, command: MENU_CMD });
      // Ikke setActiveMenuItem ved oppstart: da hopper Trimble hit når prosjektet åpnes (i stedet for Explorer)
      try { project = await api.project.getCurrentProject(); } catch (_) { try { project = await api.project.getProject(); } catch (_) { /* uten prosjektinfo */ } }
      if (project && project.name) el("title").textContent = "TB Dashbord – " + project.name;
    } catch (err) {
      console.warn("Fikk ikke kontakt med Trimble Connect", err);
    }
  }
  renderAll();
}
init();
