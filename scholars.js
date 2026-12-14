// 체텔의 학자 사전
// 시트 「학자 사전」 탭을 읽어 학자 목록과 항목 화면을 그리고,
// 논문 요약의 저자 이름을 해당 항목으로 잇는 함수(SB.authorLinkify)를 내놓아요.
(function () {
  "use strict";
  const CFG = window.SECOND_BRAIN_CONFIG || {};
  const SB = window.SB;
  const $ = (s) => document.querySelector(s);
  const esc = SB.esc;

  const FIELDS = {
    "추가 날짜": "date", "학자 ID": "id", "이름": "name", "논문 속 표기": "aliases", "구분": "group",
    "현재 소속·직위": "aff", "확인 출처": "src", "확인 날짜": "checked", "주된 연구 갈래": "branches",
    "연구 관심": "interests", "대표 업적·기여": "contrib", "설명": "desc", "이 시트의 논문 DOI": "dois", "확인 범위": "verify"
  };
  const GROUPS = ["주요 학자", "교수급 학자", "확인 못 한 저자"];
  const GROUP_NOTE = {
    "주요 학자": "본류 논문의 저자이거나, 이 시트에 논문이 두 편 이상 나오는 교수급 학자",
    "교수급 학자": "이 시트에 한 편 나오는 교수급 학자",
    "확인 못 한 저자": "본류 논문의 저자지만 지금 소속이나 직위를 1차 출처로 확인하지 못한 사람"
  };
  const st = { list: [], byId: new Map(), byDoi: new Map(), loaded: false, current: "", q: "" };

  // ---------- 불러오기 ----------
  function toRows(rows) {
    if (!rows.length) return [];
    const head = rows[0].map(h => FIELDS[String(h).trim()] || null);
    if (!head.includes("id")) throw new Error("no id column");
    return rows.slice(1).map(r => {
      const n = {};
      head.forEach((k, j) => { if (k) n[k] = String(r[j] || "").normalize("NFC").trim(); });
      return n;
    }).filter(n => n.id && n.name);
  }
  async function load() {
    const sources = [];
    if (CFG.SHEET_ID && CFG.SCHOLARS_GID) sources.push(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.SHEET_ID)}/gviz/tq?tqx=out:csv&headers=1&gid=${encodeURIComponent(CFG.SCHOLARS_GID)}`);
    if (CFG.SCHOLARS_FALLBACK_CSV) sources.push(CFG.SCHOLARS_FALLBACK_CSV);
    // 시트를 먼저 쓰고, 시트에 없는 항목만 저장소 파일에서 채워요.
    const got = await Promise.allSettled(sources.map(u => SB.fetchText(u).then(t => toRows(SB.parseCSV(t)))));
    if (!got.some(g => g.status === "fulfilled" && g.value.length)) throw new Error("no scholars");
    const seen = new Set(), out = [];
    got.forEach(g => (g.status === "fulfilled" ? g.value : []).forEach(n => {
      if (seen.has(n.id)) return; seen.add(n.id); out.push(n);
    }));
    return out;
  }
  const doisOf = (s) => String(s.dois || "").split(/[;\s]+/).map(d => d.trim().toLowerCase()).filter(Boolean);
  const aliasesOf = (s) => String(s.aliases || "").split(/;/).map(a => a.trim()).filter(a => a.length >= 3);
  const lastName = (s) => String(s.name || "").replace(/\([^)]*\)/g, "").trim().split(/\s+/).pop();

  // ---------- 저자 이름 잇기 ----------
  // html: 이스케이프된 저자 줄. 이 논문 DOI가 항목에 들어 있는 학자만 이어요.
  function authorLinkify(html, doi) {
    const key = String(doi || "").trim().toLowerCase();
    const ss = st.byDoi.get(key);
    if (!html || !ss || !ss.length) return { html, missed: [] };
    let out = String(html).normalize("NFC");
    const marks = [], missed = [];
    ss.forEach(s => {
      const hit = aliasesOf(s).map(a => esc(a)).sort((a, b) => b.length - a.length).find(a => out.includes(a));
      if (!hit) { missed.push(s); return; }
      const tok = `\u0000${marks.length}\u0000`;
      marks.push(`<a class="scholar-link" href="#s-${encodeURIComponent(s.id)}" data-scholar="${esc(s.id)}" title="학자 사전: ${esc(s.name)}">${hit}</a>`);
      out = out.replace(hit, tok);
    });
    marks.forEach((m, i) => { out = out.replace(`\u0000${i}\u0000`, m); });
    return { html: out, missed };
  }
  SB.authorLinkify = authorLinkify;
  SB.scholarsFor = (doi) => st.byDoi.get(String(doi || "").trim().toLowerCase()) || [];

  // ---------- 그리기 ----------
  function paras(text) {
    return String(text || "").split(/\n\s*\n/).map(s => s.trim()).filter(Boolean)
      .map(s => `<p>${(SB.termLinkify ? SB.termLinkify(esc(s)) : esc(s)).replace(/\n/g, "<br>")}</p>`).join("");
  }
  function papersBlock(s) {
    const ps = doisOf(s).map(d => SB.byDoi && SB.byDoi.get(d)).filter(Boolean);
    if (!ps.length) return "";
    return `<section class="nt-sec"><h3>이 시트에 나오는 논문 ${ps.length}편</h3><div class="nt-rel">${ps.map(p => `<button type="button" class="nt-relbtn" data-open="${p._i}"><span>${esc(SB.shortAuthors(p.authors))}${p.year ? ` (${esc(p.year)})` : ""}${p.isMain ? " · 본류" : ""}</span>${esc(p.title)}</button>`).join("")}</div></section>`;
  }
  function srcLink(s) {
    if (!/^https:\/\//.test(s.src || "")) return esc(s.src || "");
    let host = s.src;
    try { host = new URL(s.src).hostname.replace(/^www\./, ""); } catch (_) {}
    return `<a href="${esc(s.src)}" target="_blank" rel="noopener">${esc(host)}</a>`;
  }
  function renderEntry(id) {
    const s = st.byId.get(id);
    const box = $("#sc-main");
    if (!s) { renderOverview(); return; }
    st.current = id;
    const branches = String(s.branches || "").split(/[,;]/).map(b => b.trim()).filter(Boolean);
    box.innerHTML = `
      <article class="note scholar">
        <p class="eyebrow">${esc(s.group || "")}</p>
        <h2 class="nt-title serif">${esc(s.name)}</h2>
        ${s.aliases ? `<p class="nt-en">논문 속 표기: ${esc(s.aliases)}</p>` : ""}
        <div class="sc-aff${s.aff ? "" : " unknown"}">
          <span class="sc-lab">지금 소속·직위</span>
          <p>${s.aff ? esc(s.aff) : "1차 출처로 확인하지 못했어요."}</p>
          ${s.aff && s.src ? `<p class="sc-src">확인한 곳 ${srcLink(s)}${s.checked ? ` · ${esc(s.checked)}` : ""}</p>` : ""}
        </div>
        ${branches.length ? `<section class="nt-sec"><h3>주된 연구 갈래</h3><div class="badges sc-badges">${branches.map(SB.branchBadge).join("")}</div></section>` : ""}
        ${s.interests ? `<section class="nt-sec"><h3>연구 관심</h3><p>${esc(s.interests)}</p></section>` : ""}
        ${s.desc ? `<section class="nt-sec"><h3>어떤 학자인가요</h3>${paras(s.desc)}</section>` : ""}
        ${s.contrib ? `<section class="nt-sec"><h3>대표 업적과 기여</h3>${paras(s.contrib)}</section>` : ""}
        ${papersBlock(s)}
        ${s.verify ? `<section class="nt-sec nt-verify"><h3>확인 범위</h3><p>${esc(s.verify)}</p></section>` : ""}
        <p class="nt-back"><a href="#scholars" data-scholar-home>학자 목록으로</a></p>
      </article>`;
    markIndex();
    if (location.hash !== "#s-" + id) history.replaceState(null, "", "#s-" + encodeURIComponent(id));
  }
  function groupsOf(ss) {
    const m = new Map();
    ss.forEach(s => { const g = s.group || "기타"; if (!m.has(g)) m.set(g, []); m.get(g).push(s); });
    m.forEach(list => list.sort((a, b) => lastName(a).localeCompare(lastName(b), "en")));
    return [...m.entries()].sort((a, b) => (GROUPS.indexOf(a[0]) + 1 || 99) - (GROUPS.indexOf(b[0]) + 1 || 99));
  }
  function renderOverview() {
    st.current = "";
    $("#sc-main").innerHTML = `<div class="nt-overview">${groupsOf(st.list).map(([g, ss]) => `
      <section class="nt-group"><h3>${esc(g)} <span>${ss.length}</span></h3>
        ${GROUP_NOTE[g] ? `<p class="sc-gnote">${esc(GROUP_NOTE[g])}</p>` : ""}
        <div class="nt-cards">${ss.map(s => `<a class="nt-card sc-card" href="#s-${encodeURIComponent(s.id)}" data-scholar="${esc(s.id)}"><b>${esc(s.name)}</b><span>${esc(s.aff || "소속 확인 못 함")}</span></a>`).join("")}</div>
      </section>`).join("")}</div>`;
    markIndex();
  }
  function renderIndex() {
    const q = st.q.trim().toLowerCase();
    const ss = q ? st.list.filter(s => [s.name, s.aliases, s.aff, s.interests, s.branches].join(" ").toLowerCase().includes(q)) : st.list;
    $("#sc-index").innerHTML = ss.length ? groupsOf(ss).map(([g, list]) => `
      <div class="nt-ixg"><p class="nt-ixh">${esc(g)}</p><ol>${list.map(s => `<li><a href="#s-${encodeURIComponent(s.id)}" data-scholar="${esc(s.id)}">${esc(s.name)}</a></li>`).join("")}</ol></div>`).join("")
      : `<p class="muted nt-none">찾는 학자가 없어요.</p>`;
    markIndex();
  }
  function markIndex() {
    document.querySelectorAll("#sc-index a[data-scholar]").forEach(a => a.setAttribute("aria-current", a.dataset.scholar === st.current ? "true" : "false"));
  }

  // ---------- 열기 ----------
  function openScholar(id) {
    const dlg = $("#detail");
    if (dlg && dlg.open) dlg.close();
    SB.setView("scholars");
    if (!st.loaded) { st.pending = id; return; }
    if (id) renderEntry(id); else renderOverview();
    const hash = id ? "#s-" + encodeURIComponent(id) : "#scholars";
    setTimeout(() => { if (location.hash !== hash) history.replaceState(null, "", hash); }, 0);
    const narrow = window.matchMedia("(max-width: 960px)").matches;
    const target = id && narrow ? $("#sc-main") : $("#view-scholars");
    if (target) target.scrollIntoView({ block: "start" });
  }
  SB.openScholar = openScholar;

  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-scholar], [data-scholar-home]");
    if (!a) return;
    e.preventDefault();
    openScholar(a.hasAttribute("data-scholar-home") ? "" : a.dataset.scholar);
  });
  $("#view-scholars").addEventListener("click", (e) => {
    const o = e.target.closest("[data-open]");
    if (!o) return;
    e.preventDefault();
    const p = SB.state.papers.find(x => x._i === +o.dataset.open);
    if (p) SB.openDetail(p);
  });
  $("#sc-q").addEventListener("input", (e) => { st.q = e.target.value; renderIndex(); });

  function applyHash() {
    const m = location.hash.match(/^#s-(.+)$/);
    if (m) renderEntry(decodeURIComponent(m[1]));
    else if (!st.current) renderOverview();
  }
  SB.onScholarsShow = () => { if (st.loaded) applyHash(); };
  window.addEventListener("hashchange", () => {
    const m = location.hash.match(/^#s-(.+)$/);
    if (m) openScholar(decodeURIComponent(m[1]));
    else if (location.hash === "#scholars") openScholar("");
  });

  function start() {
    load().then(list => {
      st.list = list;
      st.byId = new Map(list.map(s => [s.id, s]));
      st.byDoi = new Map();
      list.forEach(s => doisOf(s).forEach(d => { if (!st.byDoi.has(d)) st.byDoi.set(d, []); st.byDoi.get(d).push(s); }));
      st.loaded = true;
      $("#sc-status").hidden = true;
      const n = (g) => list.filter(s => s.group === g).length;
      $("#sc-count").textContent = `학자 ${list.length}명 · 주요 ${n("주요 학자")} · 교수급 ${n("교수급 학자")} · 확인 못 함 ${n("확인 못 한 저자")}`;
      renderIndex();
      if (st.pending !== undefined) { const id = st.pending; st.pending = undefined; id ? renderEntry(id) : renderOverview(); }
      else applyHash();
      if (SB.refreshDetailTerms) SB.refreshDetailTerms();
    }).catch(() => {
      $("#sc-status").textContent = "학자 사전을 불러오지 못했어요.";
    });
  }
  if (SB.ready) start(); else SB.listeners.push(() => start());
})();
