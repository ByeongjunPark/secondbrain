// 체텔의 연구방법 공부노트
// 시트 「방법 노트」 탭을 읽어 노트 목록과 노트 화면을 그리고,
// 논문 요약 속 용어를 해당 노트로 잇는 함수(SB.termLinkify)를 내놓아요.
(function () {
  "use strict";
  const CFG = window.SECOND_BRAIN_CONFIG || {};
  const SB = window.SB;
  const $ = (s) => document.querySelector(s);
  const esc = SB.esc;

  const FIELDS = {
    "추가 날짜": "date", "노트 ID": "id", "이름": "name", "영어 이름": "en", "같은 말": "aliases",
    "한 줄 뜻": "one", "노트 본문": "body", "교육 연구 예시": "ex", "작은 데이터 예시": "data",
    "이 논문들에서는": "papers", "읽을 때 주의할 점": "caution", "관련 논문 DOI": "dois",
    "확인 범위": "verify", "이어지는 노트": "next", "갈래": "group", "계산 방법": "calc", "언제 쓰나": "when",
    "도식": "figure", "도식 설명": "figureNote"
  };
  const GROUPS = ["연구 설계", "통계 검정", "효과크기·신뢰도", "측정", "모형", "학습분석·과정 분석", "메타분석·문헌고찰"];
  const st = { notes: [], byId: new Map(), re: null, aliasTo: new Map(), loaded: false, current: "", q: "" };

  // ---------- 불러오기 ----------
  function toNotes(rows) {
    if (!rows.length) return [];
    const head = rows[0].map(h => FIELDS[String(h).trim()] || null);
    if (!head.includes("id")) throw new Error("no id column");
    return rows.slice(1).map(r => {
      const n = {};
      head.forEach((k, j) => { if (k) n[k] = String(r[j] || "").trim(); });
      return n;
    }).filter(n => n.id && n.name);
  }
  async function load() {
    const sources = [];
    if (CFG.SHEET_ID && CFG.NOTES_GID) sources.push(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.SHEET_ID)}/gviz/tq?tqx=out:csv&headers=1&gid=${encodeURIComponent(CFG.NOTES_GID)}`);
    if (CFG.NOTES_FALLBACK_CSV) sources.push(CFG.NOTES_FALLBACK_CSV);
    // 시트를 먼저 쓰고, 시트에 없는 노트만 저장소 파일에서 채워요.
    const got = await Promise.allSettled(sources.map(u => SB.fetchText(u).then(t => toNotes(SB.parseCSV(t)))));
    if (!got.some(g => g.status === "fulfilled" && g.value.length)) throw new Error("no notes");
    const seen = new Set(), out = [];
    got.forEach(g => (g.status === "fulfilled" ? g.value : []).forEach(n => {
      if (seen.has(n.id)) return; seen.add(n.id); out.push(n);
    }));
    return out;
  }

  // ---------- 용어 잇기 ----------
  const isAscii = (c) => /[A-Za-z0-9]/.test(c || "");
  function buildIndex() {
    st.aliasTo = new Map();
    st.notes.forEach(n => {
      [n.name, ...String(n.aliases || "").split(/[;\n]/)].map(a => a.trim()).filter(a => a.length >= 2)
        .forEach(a => { const k = esc(a); if (!st.aliasTo.has(k)) st.aliasTo.set(k, n.id); });
    });
    const keys = [...st.aliasTo.keys()].sort((a, b) => b.length - a.length)
      .map(k => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    st.re = keys.length ? new RegExp(keys.join("|"), "g") : null;
  }
  // html: 이미 이스케이프된 글(태그가 섞여 있어도 됨). 노트마다 처음 나온 곳 한 번만 잇고, 링크 안은 건드리지 않아요.
  function termLinkify(html, opts) {
    if (!st.re || !html) return html;
    const skip = (opts && opts.skip) || "";
    const used = new Set(skip ? [skip] : []);
    let inA = 0;
    return String(html).split(/(<[^>]+>)/).map(part => {
      if (part.startsWith("<")) {
        if (/^<a[\s>]/i.test(part)) inA++; else if (/^<\/a>/i.test(part)) inA = Math.max(0, inA - 1);
        return part;
      }
      if (inA) return part;
      return part.replace(st.re, (m, off, s) => {
        const id = st.aliasTo.get(m);
        if (!id || used.has(id)) return m;
        if (isAscii(m[0]) && isAscii(s[off - 1])) return m;
        if (isAscii(m[m.length - 1]) && isAscii(s[off + m.length])) return m;
        used.add(id);
        const n = st.byId.get(id);
        return `<a class="term" href="#n-${encodeURIComponent(id)}" data-note="${esc(id)}" title="${esc(n ? n.one : "")}">${m}</a>`;
      });
    }).join("");
  }
  SB.termLinkify = (html, opts) => termLinkify(html, opts);

  // 「Fan 외(2025)」 같은 표기를 논문 카드로 잇기 (첫 저자 성의 첫 낱말 + 연도)
  function paperKeyIndex() {
    const m = new Map();
    (SB.state.papers || []).forEach(p => {
      const first = String(p.firstAuthor || "").split(/\s+/)[0];
      if (first && p.year && !m.has(first + "|" + p.year)) m.set(first + "|" + p.year, p);
    });
    return m;
  }
  const AY = /(\p{Lu}[\p{L}'’\-]+)([^()\n]{0,40}?)\((\d{4})\)/gu;
  function citeLinkify(html) {
    const idx = paperKeyIndex();
    return html.replace(AY, (m, first, mid, year) => {
      const p = idx.get(first.toLowerCase() + "|" + year);
      return p ? `<a href="#p${p._i}" class="cite" data-open="${p._i}">${m}</a>` : m;
    });
  }

  // ---------- 그리기 ----------
  function paras(text, selfId) {
    return String(text || "").split(/\n\s*\n/).map(s => s.trim()).filter(Boolean)
      .map(s => `<p>${termLinkify(esc(s), { skip: selfId }).replace(/\n/g, "<br>")}</p>`).join("");
  }
  function dataBlock(text) {
    const lines = String(text || "").split(/\n/);
    let html = "", rows = [];
    const flush = () => {
      if (!rows.length) return;
      const cells = rows.map(l => l.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(c => c.trim()));
      const [h, ...b] = cells;
      html += `<div class="nt-tablewrap"><table class="nt-table"><thead><tr>${h.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${b.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      rows = [];
    };
    lines.forEach(l => {
      if (/^\s*\|/.test(l)) rows.push(l);
      else { flush(); if (l.trim()) html += `<p>${esc(l.trim())}</p>`; }
    });
    flush();
    return html;
  }
  function calcBlock(text, selfId) {
    const lines = String(text || "").split(/\n/);
    let html = "", rows = [], steps = [];
    const flushT = () => {
      if (!rows.length) return;
      const cells = rows.map(l => l.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(c => c.trim()));
      const [h, ...b] = cells;
      html += `<div class="nt-tablewrap"><table class="nt-table"><thead><tr>${h.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${b.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      rows = [];
    };
    const flushS = () => {
      if (!steps.length) return;
      html += `<ol class="nt-steps">${steps.map(s => `<li>${termLinkify(esc(s), { skip: selfId })}</li>`).join("")}</ol>`;
      steps = [];
    };
    lines.forEach(raw => {
      const l = raw.trim();
      if (/^\|/.test(l)) { flushS(); rows.push(l); return; }
      flushT();
      const m = l.match(/^(\d+)\)\s*(.*)$/);
      if (m) { steps.push(m[2]); return; }
      flushS();
      if (!l) return;
      const f = l.match(/^식(\([^)]*\))?:\s*(.*)$/);
      if (f) html += `<p class="nt-formula">${f[1] ? `<span>${esc(f[1].slice(1, -1))}</span>` : ""}${esc(f[2])}</p>`;
      else if (/^읽는 법:/.test(l)) html += `<p class="nt-read"><strong>읽는 법</strong> ${termLinkify(esc(l.replace(/^읽는 법:\s*/, "")), { skip: selfId })}</p>`;
      else html += `<p>${termLinkify(esc(l), { skip: selfId })}</p>`;
    });
    flushT(); flushS();
    return html;
  }
  function whenBlock(text, selfId) {
    const items = String(text || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
    return `<dl class="nt-when">${items.map(s => {
      const m = s.match(/^([^:]{2,16}):\s*(.*)$/);
      return m ? `<div><dt>${esc(m[1])}</dt><dd>${termLinkify(esc(m[2]), { skip: selfId })}</dd></div>` : `<div><dd>${termLinkify(esc(s), { skip: selfId })}</dd></div>`;
    }).join("")}</dl>`;
  }
  function paperLines(text, selfId) {
    const items = String(text || "").split(/\n+/).map(s => s.trim()).filter(Boolean);
    return `<ul class="nt-papers">${items.map(s => `<li>${termLinkify(citeLinkify(esc(s)), { skip: selfId })}</li>`).join("")}</ul>`;
  }
  function related(n) {
    const dois = String(n.dois || "").split(/[;\s]+/).map(d => d.trim().toLowerCase()).filter(Boolean);
    const ps = dois.map(d => SB.byDoi && SB.byDoi.get(d)).filter(Boolean);
    if (!ps.length) return "";
    return `<section class="nt-sec"><h3>이 노트가 기대는 논문</h3><div class="nt-rel">${ps.map(p => `<button type="button" class="nt-relbtn" data-open="${p._i}"><span>${esc(SB.shortAuthors(p.authors))}${p.year ? ` (${esc(p.year)})` : ""}</span>${esc(p.title)}</button>`).join("")}</div></section>`;
  }
  function nextChips(n) {
    const ids = String(n.next || "").split(/[;\s]+/).filter(id => st.byId.has(id));
    return ids.length ? `<section class="nt-sec"><h3>이어서 읽을 노트</h3><div class="nt-next">${ids.map(id => `<a class="chip" href="#n-${encodeURIComponent(id)}" data-note="${esc(id)}">${esc(st.byId.get(id).name)}</a>`).join("")}</div></section>` : "";
  }
  function appearsIn(n) {
    // 지금 시트의 논문 요약에서 이 노트의 말이 실제로 나오는 논문 수
    const keys = [...st.aliasTo.entries()].filter(([, id]) => id === n.id).map(([k]) => k);
    const ps = (SB.state.papers || []).filter(p => {
      const t = esc([p.aim, p.theory, p.method, p.results, p.implications, p.schema, p.scope].join(" "));
      return keys.some(k => t.includes(k));
    });
    return ps;
  }
  function renderNote(id) {
    const n = st.byId.get(id);
    const box = $("#nt-main");
    if (!n) { renderOverview(); return; }
    st.current = id;
    const ps = appearsIn(n);
    box.innerHTML = `
      <article class="note">
        <p class="eyebrow">${esc(n.group || "")}</p>
        <h2 class="nt-title serif">${esc(n.name)}</h2>
        ${n.en ? `<p class="nt-en">${esc(n.en)}</p>` : ""}
        ${n.one ? `<p class="nt-one">${esc(n.one)}</p>` : ""}
        <div class="nt-body">${paras(n.body, n.id)}</div>
        ${SB.figureHTML ? SB.figureHTML(n.figure, n.figureNote, "그림으로 보면") : ""}
        ${n.ex ? `<section class="nt-sec"><h3>교육 연구에서 예를 들면</h3>${paras(n.ex, n.id)}</section>` : ""}
        ${n.data ? `<section class="nt-sec nt-data"><h3>작은 데이터로 보면</h3>${dataBlock(n.data)}</section>` : ""}
        ${n.calc ? `<section class="nt-sec nt-calc"><h3>어떻게 계산하나요</h3>${calcBlock(n.calc, n.id)}</section>` : ""}
        ${n.when ? `<section class="nt-sec"><h3>언제 쓰나요</h3>${whenBlock(n.when, n.id)}</section>` : ""}
        ${n.papers ? `<section class="nt-sec"><h3>체텔이 읽은 논문에서는</h3>${paperLines(n.papers, n.id)}</section>` : ""}
        ${n.caution ? `<section class="nt-sec nt-caution"><h3>읽을 때 주의할 점</h3>${paras(n.caution, n.id)}</section>` : ""}
        ${related(n)}
        ${ps.length ? `<section class="nt-sec"><h3>요약에 이 용어가 나오는 논문 ${ps.length}편</h3><p class="nt-appears">${ps.map(p => `<a href="#p${p._i}" data-open="${p._i}">${esc(SB.shortAuthors(p.authors))}${p.year ? ` (${esc(p.year)})` : ""}</a>`).join(" · ")}</p></section>` : ""}
        ${nextChips(n)}
        ${n.verify ? `<section class="nt-sec nt-verify"><h3>확인 범위</h3><p>${esc(n.verify)}</p></section>` : ""}
        <p class="nt-back"><a href="#notes" data-note-home>노트 목록으로</a></p>
      </article>`;
    if (SB.mountFigures) SB.mountFigures(box);
    markIndex();
    if (location.hash !== "#n-" + id) history.replaceState(null, "", "#n-" + encodeURIComponent(id));
  }
  function renderOverview() {
    st.current = "";
    const box = $("#nt-main");
    box.innerHTML = `<div class="nt-overview">${groupsOf(st.notes).map(([g, ns]) => `
      <section class="nt-group"><h3>${esc(g)} <span>${ns.length}</span></h3>
        <div class="nt-cards">${ns.map(n => `<a class="nt-card" href="#n-${encodeURIComponent(n.id)}" data-note="${esc(n.id)}"><b>${esc(n.name)}</b><span>${esc(n.one || "")}</span></a>`).join("")}</div>
      </section>`).join("")}</div>`;
    markIndex();
  }
  function groupsOf(ns) {
    const m = new Map();
    ns.forEach(n => { const g = n.group || "기타"; if (!m.has(g)) m.set(g, []); m.get(g).push(n); });
    return [...m.entries()].sort((a, b) => (GROUPS.indexOf(a[0]) + 1 || 99) - (GROUPS.indexOf(b[0]) + 1 || 99));
  }
  function renderIndex() {
    const q = st.q.trim().toLowerCase();
    const ns = q ? st.notes.filter(n => [n.name, n.en, n.aliases, n.one].join(" ").toLowerCase().includes(q)) : st.notes;
    $("#nt-index").innerHTML = ns.length ? groupsOf(ns).map(([g, list]) => `
      <div class="nt-ixg"><p class="nt-ixh">${esc(g)}</p><ol>${list.map(n => `<li><a href="#n-${encodeURIComponent(n.id)}" data-note="${esc(n.id)}">${esc(n.name)}</a></li>`).join("")}</ol></div>`).join("")
      : `<p class="muted nt-none">찾는 노트가 없어요.</p>`;
    markIndex();
  }
  function markIndex() {
    document.querySelectorAll("#nt-index a[data-note]").forEach(a => a.setAttribute("aria-current", a.dataset.note === st.current ? "true" : "false"));
  }

  // ---------- 열기 ----------
  function openNote(id) {
    const dlg = $("#detail");
    if (dlg && dlg.open) dlg.close();
    SB.setView("notes");
    if (!st.loaded) { st.pending = id; return; }
    if (id) renderNote(id); else renderOverview();
    const hash = id ? "#n-" + encodeURIComponent(id) : "#notes";
    // 대화상자의 close 이벤트가 주소를 지운 뒤에 다시 적어요.
    setTimeout(() => { if (location.hash !== hash) history.replaceState(null, "", hash); }, 0);
    const narrow = window.matchMedia("(max-width: 960px)").matches;
    const target = id && narrow ? $("#nt-main") : $("#view-notes");
    if (target) target.scrollIntoView({ block: "start" });
  }
  SB.openNote = openNote;

  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-note], [data-note-home]");
    if (!a) return;
    e.preventDefault();
    openNote(a.hasAttribute("data-note-home") ? "" : a.dataset.note);
  });
  $("#view-notes").addEventListener("click", (e) => {
    const o = e.target.closest("[data-open]");
    if (!o) return;
    e.preventDefault();
    const p = SB.state.papers.find(x => x._i === +o.dataset.open);
    if (p) SB.openDetail(p);
  });
  $("#nt-q").addEventListener("input", (e) => { st.q = e.target.value; renderIndex(); });

  function applyHash() {
    const m = location.hash.match(/^#n-(.+)$/);
    if (m) renderNote(decodeURIComponent(m[1]));
    else if (!st.current) renderOverview();
  }
  SB.onNotesShow = () => { if (st.loaded) applyHash(); };
  // 주소창에 노트 주소를 직접 넣거나 뒤로 가기를 했을 때도 노트를 열어요.
  window.addEventListener("hashchange", () => {
    const m = location.hash.match(/^#n-(.+)$/);
    if (m) openNote(decodeURIComponent(m[1]));
    else if (location.hash === "#notes") openNote("");
  });

  function start() {
    load().then(notes => {
      st.notes = notes;
      st.byId = new Map(notes.map(n => [n.id, n]));
      buildIndex();
      st.loaded = true;
      $("#nt-status").hidden = true;
      $("#nt-count").textContent = `노트 ${notes.length}개`;
      renderIndex();
      if (st.pending !== undefined) { const id = st.pending; st.pending = undefined; id ? renderNote(id) : renderOverview(); }
      else applyHash();
      if (SB.refreshDetailTerms) SB.refreshDetailTerms();
    }).catch(() => {
      $("#nt-status").textContent = "공부노트를 불러오지 못했어요.";
    });
  }
  // 논문 목록이 먼저 있어야 「이 노트가 기대는 논문」을 그릴 수 있어요.
  if (SB.ready) start(); else SB.listeners.push(() => start());
})();
