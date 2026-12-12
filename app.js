(() => {
  "use strict";
  const CFG = window.SECOND_BRAIN_CONFIG || {};
  const AXES = CFG.AXES || ["피드백 리터러시", "페이딩 설계", "학습자 주체성·SRL"];

  // 시트 머리글 → 내부 필드 이름. 열 순서가 바뀌어도 머리글 이름으로 찾아요.
  const FIELDS = {
    "날짜": "date", "제목": "title", "저자": "authors", "저널": "journal",
    "연도": "year", "DOI": "doi", "축": "axes", "연구 목적": "aim",
    "이론적 배경": "theory", "설계·방법": "method", "결과": "results",
    "시사점": "implications", "스키마 확장 방안": "schema", "확인 범위": "scope"
  };
  const SECTIONS = [
    ["aim", "연구 목적"], ["theory", "이론적 배경"], ["method", "설계·방법"],
    ["results", "결과"], ["implications", "시사점"], ["schema", "내 연구 스키마 확장 방안", true]
  ];

  const $ = (s) => document.querySelector(s);
  const state = { papers: [], q: "", axes: new Set(), journal: "", year: "", scope: "", sort: "date-desc" };

  // ---------- CSV ----------
  function parseCSV(text) {
    const rows = []; let row = []; let cell = ""; let inQ = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
        else cell += c;
      } else if (c === '"') inQ = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += c;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(v => v.trim() !== ""));
  }

  function toPapers(rows) {
    if (!rows.length) return [];
    const head = rows[0].map(h => FIELDS[h.trim()] || null);
    return rows.slice(1).map((r, i) => {
      const p = { _i: i };
      head.forEach((k, j) => { if (k) p[k] = (r[j] || "").trim(); });
      p.axisList = splitAxes(p.axes || "");
      p.doi = normDoi(p.doi || "");
      p.year = (p.year || "").replace(/\.0$/, "");
      p._hay = Object.values(p).filter(v => typeof v === "string").join(" \n ").toLowerCase();
      return p;
    }).filter(p => p.title);
  }

  function splitAxes(s) {
    return s.split(/[,;\/|]+/).map(x => x.trim()).filter(Boolean);
  }
  function normDoi(d) {
    return d.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").trim();
  }
  function axisClass(a) {
    const n = a.replace(/\s/g, "");
    if (n.includes("피드백")) return "ax1";
    if (n.includes("페이딩")) return "ax2";
    if (n.includes("주체") || n.toUpperCase().includes("SRL")) return "ax3";
    return "";
  }

  // ---------- 불러오기 ----------
  async function fetchText(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const t = await res.text();
    if (/^\s*<!doctype html|^\s*<html/i.test(t)) throw new Error("not csv");
    return t;
  }
  async function load() {
    const sources = [];
    if (CFG.SHEET_ID) {
      sources.push(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.SHEET_ID)}/gviz/tq?tqx=out:csv&headers=1&gid=${encodeURIComponent(CFG.SHEET_GID || "0")}`);
    }
    if (CFG.FALLBACK_CSV) sources.push(CFG.FALLBACK_CSV);
    let lastErr, sheetFailed = false;
    for (const [n, url] of sources.entries()) {
      try {
        const papers = toPapers(parseCSV(await fetchText(url)));
        return { papers, from: url, sheetFailed };
      } catch (e) { lastErr = e; if (n === 0 && CFG.SHEET_ID) sheetFailed = true; }
    }
    throw lastErr || new Error("no source");
  }

  // ---------- 화면 ----------
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function hl(s) {
    const t = esc(s);
    const q = state.q.trim();
    if (!q) return t;
    const terms = q.split(/\s+/).filter(Boolean).map(w => esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return t.replace(new RegExp("(" + terms.join("|") + ")", "gi"), "<mark>$1</mark>");
  }

  function fillSelect(sel, values) {
    const el = $(sel); const cur = el.value;
    el.innerHTML = '<option value="">전체</option>' + values.map(v => `<option>${esc(v)}</option>`).join("");
    el.value = values.includes(cur) ? cur : "";
  }
  const uniq = (arr) => [...new Set(arr.filter(Boolean))];

  function buildControls() {
    const ps = state.papers;
    const chips = $("#axis-chips");
    const extraAxes = uniq(ps.flatMap(p => p.axisList)).filter(a => !AXES.includes(a));
    chips.innerHTML = [...AXES, ...extraAxes].map(a =>
      `<button type="button" class="chip" aria-pressed="${state.axes.has(a)}" data-axis="${esc(a)}">${esc(a)}</button>`).join("");
    fillSelect("#journal", uniq(ps.map(p => p.journal)).sort((a, b) => a.localeCompare(b)));
    fillSelect("#year", uniq(ps.map(p => p.year)).sort().reverse());
    fillSelect("#scope", uniq(ps.map(p => p.scope)).sort());
  }

  function filtered() {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    let out = state.papers.filter(p =>
      words.every(w => p._hay.includes(w)) &&
      (!state.axes.size || [...state.axes].every(a => p.axisList.includes(a))) &&
      (!state.journal || p.journal === state.journal) &&
      (!state.year || p.year === state.year) &&
      (!state.scope || p.scope === state.scope));
    const by = {
      "date-desc": (a, b) => (b.date || "").localeCompare(a.date || "") || b._i - a._i,
      "date-asc": (a, b) => (a.date || "").localeCompare(b.date || "") || a._i - b._i,
      "year-desc": (a, b) => (b.year || "").localeCompare(a.year || "") || (b.date || "").localeCompare(a.date || ""),
      "title": (a, b) => a.title.localeCompare(b.title)
    }[state.sort];
    return out.sort(by);
  }

  function renderStats() {
    const ps = state.papers;
    const days = uniq(ps.map(p => p.date)).length;
    const parts = [`<span class="stat">논문 <b>${ps.length}</b>편</span>`, `<span class="stat">기록한 날 <b>${days}</b>일</span>`];
    AXES.forEach(a => parts.push(`<span class="stat">${esc(a)} <b>${ps.filter(p => p.axisList.includes(a)).length}</b></span>`));
    $("#stats").innerHTML = parts.join("");
  }

  function render() {
    const list = filtered();
    const total = state.papers.length;
    $("#status").textContent = !total ? "아직 쌓인 논문이 없어요. 아침 요약이 시트에 기록되면 여기에 나타나요."
      : list.length === total ? `전체 ${total}편` : `${total}편 중 ${list.length}편`;
    $("#list").innerHTML = list.map(p => `
      <button type="button" class="card" data-i="${p._i}">
        <h2>${hl(p.title)}</h2>
        <div class="meta">${hl(p.authors || "")}${p.journal ? " · " + hl(p.journal) : ""}${p.year ? " · " + esc(p.year) : ""}</div>
        <div class="badges">${p.axisList.map(a => `<span class="badge ${axisClass(a)}">${esc(a)}</span>`).join("")}${p.scope ? `<span class="badge">${esc(p.scope)}</span>` : ""}</div>
        ${p.schema || p.results ? `<p class="preview">${hl(p.schema || p.results)}</p>` : ""}
        ${p.date ? `<div class="read-date">${esc(p.date)} 읽음</div>` : ""}
      </button>`).join("");
  }

  function openDetail(p) {
    const doiLink = p.doi ? `<a href="https://doi.org/${encodeURI(p.doi)}" target="_blank" rel="noopener">doi:${esc(p.doi)}</a>` : "";
    const apa = apaCite(p);
    $("#d-body").innerHTML = `
      <h2 class="d-title" id="d-title">${esc(p.title)}</h2>
      <p class="d-cite">${esc(p.authors || "")}${p.year ? ` (${esc(p.year)})` : ""}${p.journal ? ". <i>" + esc(p.journal) + "</i>" : ""}${doiLink ? ". " + doiLink : ""}</p>
      <div class="badges">${p.axisList.map(a => `<span class="badge ${axisClass(a)}">${esc(a)}</span>`).join("")}${p.scope ? `<span class="badge">${esc(p.scope)}</span>` : ""}${p.date ? `<span class="badge">${esc(p.date)} 읽음</span>` : ""}</div>
      ${SECTIONS.filter(([k]) => p[k]).map(([k, label, hi]) => `
        <section class="sec${hi ? " highlight" : ""}"><h3>${label}</h3><p>${esc(p[k])}</p></section>`).join("")}
      <div class="d-actions">
        <button type="button" id="copy-apa">APA 서지 복사</button>
        <button type="button" id="copy-link">이 논문 링크 복사</button>
      </div>`;
    $("#copy-apa").onclick = (e) => copy(apa, e.target, "복사했어요");
    $("#copy-link").onclick = (e) => copy(location.href.split("#")[0] + "#p" + p._i, e.target, "복사했어요");
    history.replaceState(null, "", "#p" + p._i);
    const d = $("#detail");
    if (!d.open) d.showModal();
    d.scrollTop = 0;
  }
  function apaCite(p) {
    return `${p.authors || ""}${p.year ? ` (${p.year}).` : "."} ${p.title}.${p.journal ? " " + p.journal + "." : ""}${p.doi ? " https://doi.org/" + p.doi : ""}`.trim();
  }
  async function copy(text, btn, done) {
    try { await navigator.clipboard.writeText(text); const t = btn.textContent; btn.textContent = done; setTimeout(() => btn.textContent = t, 1400); } catch (_) {}
  }

  // ---------- 이벤트 ----------
  let timer;
  $("#q").addEventListener("input", (e) => { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value; render(); }, 120); });
  $("#axis-chips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-axis]"); if (!b) return;
    const a = b.dataset.axis;
    state.axes.has(a) ? state.axes.delete(a) : state.axes.add(a);
    b.setAttribute("aria-pressed", state.axes.has(a));
    render();
  });
  [["#journal", "journal"], ["#year", "year"], ["#scope", "scope"], ["#sort", "sort"]].forEach(([s, k]) =>
    $(s).addEventListener("change", (e) => { state[k] = e.target.value; render(); }));
  $("#reset").addEventListener("click", () => {
    Object.assign(state, { q: "", journal: "", year: "", scope: "", sort: "date-desc" }); state.axes.clear();
    $("#q").value = ""; ["#journal", "#year", "#scope"].forEach(s => $(s).value = ""); $("#sort").value = "date-desc";
    buildControls(); render();
  });
  $("#list").addEventListener("click", (e) => {
    const c = e.target.closest(".card"); if (!c) return;
    const p = state.papers.find(x => x._i === +c.dataset.i); if (p) openDetail(p);
  });
  const dlg = $("#detail");
  dlg.addEventListener("click", (e) => { if (e.target === dlg || e.target.closest("[data-close]")) dlg.close(); });
  dlg.addEventListener("close", () => history.replaceState(null, "", location.pathname + location.search));

  // ---------- 시작 ----------
  if (CFG.TITLE) { document.title = CFG.TITLE; $("#site-title").textContent = CFG.TITLE; }
  load().then(({ papers, sheetFailed }) => {
    if (sheetFailed && !papers.length) throw new Error("sheet");
    state.papers = papers;
    buildControls(); renderStats(); render();
    $("#updated").textContent = `마지막으로 불러온 시각 ${new Date().toLocaleString("ko-KR")}`;
    const m = location.hash.match(/^#p(\d+)$/);
    if (m) { const p = papers.find(x => x._i === +m[1]); if (p) openDetail(p); }
  }).catch(() => {
    $("#status").textContent = "논문 목록을 불러오지 못했어요. 시트가 링크 공유로 열려 있는지 확인해 주세요.";
  });
})();
