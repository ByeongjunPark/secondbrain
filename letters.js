// 편지함: 세컨브레인과 주고받는 편지, 그리고 세컨브레인의 생각의 궤적
(() => {
  "use strict";
  const CFG = window.SECOND_BRAIN_CONFIG || {};
  const SB = window.SB;
  if (!SB || !document.getElementById("view-letters")) return;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => SB.esc(s);

  // 시트 「편지」 탭 머리글 → 내부 필드
  const FIELDS = {
    "날짜": "date", "번호": "no", "제목": "title", "편지": "letter", "질문": "questions",
    "병준의 답장": "reply", "답장 날짜": "replyDate", "생각의 변화": "change",
    "지금의 관점": "stance", "확신도": "confidence", "관련 논문 DOI": "dois", "변화 유형": "kind"
  };
  const HEADERS = Object.keys(FIELDS);
  const SENDER = CFG.LETTER_SENDER || "세컨브레인";
  const SC = SENDER.charCodeAt(SENDER.length - 1);
  const SB_JONG = SC >= 0xAC00 && SC <= 0xD7A3 ? (SC - 0xAC00) % 28 !== 0 : false;
  const SENDER_I = SENDER + (SB_JONG ? "이" : "가");
  const hEl = document.querySelector(".lt-h"); if (hEl) hEl.textContent = `${SENDER}${SB_JONG ? "과" : "와"}의 서신`;
  const st = { letters: [], raw: [], view: "letters", newestFirst: true, loaded: false, error: "" };

  // ---------- 불러오기 ----------
  function toLetters(rows) {
    if (!rows.length) return [];
    const head = rows[0].map(h => FIELDS[h.trim()] || null);
    if (!head.includes("letter")) throw new Error("no letter column");
    return rows.slice(1).map((r, i) => {
      const l = { _i: i };
      head.forEach((k, j) => { if (k) l[k] = String(r[j] || "").replace(/\r\n?/g, "\n").trim(); });
      l.no = String(l.no || "").replace(/\.0$/, "") || String(i + 1);
      l.n = parseInt(l.no, 10) || i + 1;
      const c = parseFloat(l.confidence); l.conf = c >= 1 && c <= 5 ? c : null;
      l.doiList = [...new Set((String(l.dois || "").match(/10\.\d{4,9}\/[^\s,;)\]]+/g) || []).map(SB.normDoi))];
      return l;
    }).filter(l => l.letter);
  }
  async function load() {
    const sources = [];
    if (CFG.SHEET_ID && CFG.LETTERS_GID) {
      sources.push(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.SHEET_ID)}/gviz/tq?tqx=out:csv&headers=1&gid=${encodeURIComponent(CFG.LETTERS_GID)}`);
    }
    if (CFG.LETTERS_FALLBACK_CSV) sources.push(CFG.LETTERS_FALLBACK_CSV);
    let lastErr;
    for (const url of sources) {
      try {
        const rows = SB.parseCSV(await SB.fetchText(url));
        const letters = toLetters(rows);
        st.raw = rows;
        return letters;
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error("no source");
  }

  // ---------- 논문 잇기 ----------
  function paperIndex() {
    const ay = new Map();
    (SB.state.papers || []).forEach(p => {
      if (!p.firstAuthor || !p.year) return;
      const k = p.firstAuthor + "|" + p.year;
      if (!ay.has(k)) ay.set(k, p);
    });
    return ay;
  }
  // 본문의 "Bastani 외(2025)", "Brown, Collins, Duguid(1989)" 같은 표기를 사이트의 논문 카드로 잇기
  const AY_RE = /([A-Z][A-Za-z'’\-]+)((?:,\s*[A-Z][A-Za-z'’\-]+)*(?:\s*(?:&amp;|와|과|and)\s*[A-Z][A-Za-z'’\-]+)?)(\s*외)?\s*\((\d{4})\)/g;
  function linkify(html, ay) {
    return html.replace(AY_RE, (m, first, rest, et, year) => {
      const p = ay.get(first.toLowerCase() + "|" + year);
      return p ? `<a href="#p${p._i}" class="cite" data-open="${p._i}">${m}</a>` : m;
    });
  }
  function paras(text, ay, cls) {
    return String(text || "").split(/\n\s*\n/).map(s => s.trim()).filter(Boolean)
      .map(s => `<p${cls ? ` class="${cls}"` : ""}>${linkify(esc(s), ay).replace(/\n/g, "<br>")}</p>`).join("");
  }
  function splitLetter(text) {
    const ps = String(text || "").split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
    let salute = "", sign = "";
    if (ps.length > 1 && ps[0].length <= 30 && /께\s*[,.]?$/.test(ps[0])) salute = ps.shift();
    if (ps.length > 1 && ps[ps.length - 1].length <= 30 && /(드림|올림|씀)\s*\.?$/.test(ps[ps.length - 1])) sign = ps.pop();
    return { salute, body: ps.join("\n\n"), sign };
  }
  function questionsHtml(q, ay) {
    const items = String(q || "").split(/\n+/).map(s => s.trim()).filter(Boolean)
      .map(s => s.replace(/^\s*(\d+[.)]|[-•·])\s*/, ""));
    return items.length ? `<ol class="lt-q">${items.map(s => `<li>${linkify(esc(s), ay)}</li>`).join("")}</ol>` : "";
  }
  function fmtDate(d) {
    const m = String(d || "").match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) return esc(d || "");
    const dt = new Date(+m[1], +m[2] - 1, +m[3]);
    const wd = "일월화수목금토"[dt.getDay()];
    return `${m[1]}년 ${+m[2]}월 ${+m[3]}일 ${wd}요일`;
  }
  function confDots(c) {
    if (!c) return "";
    return `<span class="conf" role="img" aria-label="확신도 5점 중 ${c}">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= c ? "on" : ""}"></i>`).join("")}<b>${c}/5</b></span>`;
  }
  const sheetUrl = () => CFG.SHEET_ID ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.SHEET_ID)}/edit#gid=${encodeURIComponent(CFG.LETTERS_GID || "0")}` : "";

  // ---------- 편지 ----------
  function renderLetters() {
    const ay = paperIndex();
    const list = st.newestFirst ? [...st.letters].reverse() : st.letters;
    const latest = st.letters[st.letters.length - 1];
    $("#lt-letters").innerHTML = list.map(l => {
      const { salute, body, sign } = splitLetter(l.letter);
      const refs = l.doiList.map(d => {
        const p = SB.byDoi && SB.byDoi.get(d.toLowerCase());
        return p ? `<button type="button" class="ref" data-open="${p._i}" title="${esc(p.title)}">${esc(SB.shortAuthors(p.authors).split(",")[0])}${p.year ? ` (${esc(p.year)})` : ""}</button>`
          : `<a class="ref" href="${SB.doiUrl(d)}" target="_blank" rel="noopener">doi:${esc(d)}</a>`;
      }).join("");
      const waiting = !l.reply;
      const reply = waiting ? `
        <div class="lt-reply pending">
          <p class="lt-from">병준의 답장</p>
          <p class="muted">${l === latest ? "아직 답장을 기다리고 있어요. 아침 메시지에 채팅으로 답하거나 시트의 ‘병준의 답장’ 칸에 적으면, 다음 편지가 그 답에서 이어져요." : "이 편지에는 답장이 없었어요."}</p>
          ${l === latest && sheetUrl() ? `<a class="btn" href="${sheetUrl()}" target="_blank" rel="noopener">시트에서 답장 쓰기</a>` : ""}
        </div>` : `
        <div class="lt-reply">
          <p class="lt-from">병준의 답장${l.replyDate ? `<span>${fmtDate(l.replyDate)}</span>` : ""}</p>
          <div class="lt-reply-body">${paras(l.reply, ay)}</div>
        </div>`;
      return `
      <article class="letter" id="l${l.n}" aria-labelledby="l${l.n}-t">
        <header class="lt-head">
          <span class="lt-no">편지 ${esc(l.no)}</span>
          <time datetime="${esc(l.date)}">${fmtDate(l.date)}</time>
        </header>
        <div class="paper">
          ${l.title ? `<h3 class="lt-title serif" id="l${l.n}-t">${esc(l.title)}</h3>` : `<h3 class="sr" id="l${l.n}-t">편지 ${esc(l.no)}</h3>`}
          ${salute ? `<p class="salute">${esc(salute)}</p>` : ""}
          <div class="lt-body">${paras(body, ay)}</div>
          ${sign ? `<p class="sign">${esc(sign)}</p>` : ""}
          ${l.questions ? `<section class="lt-qbox"><h4>오늘의 질문</h4>${questionsHtml(l.questions, ay)}</section>` : ""}
          ${refs ? `<div class="lt-refs"><span>함께 읽은 논문</span>${refs}</div>` : ""}
          ${l.change || l.stance ? `
          <details class="lt-meta">
            <summary>${esc(SENDER)}의 자기 점검${l.kind ? ` · ${esc(l.kind)}` : ""}${l.conf ? ` · 확신도 ${l.conf}/5` : ""}</summary>
            ${l.stance ? `<p class="stance">${esc(l.stance)}</p>` : ""}
            ${l.change ? `<p>${linkify(esc(l.change), ay)}</p>` : ""}
            <button type="button" class="linkish" data-goto-mind="${l.n}">생각의 궤적에서 보기</button>
          </details>` : ""}
        </div>
        ${reply}
      </article>`;
    }).join("");
  }

  // ---------- 생각의 궤적 ----------
  // 변화 유형: 기준선, 지킴(반박을 받고도 유지), 넓힘(조건이나 범위를 보탬), 고침(입장을 바꿈), 뒤집음, 새 관점
  const KIND_CLASS = { "기준선": "base", "지킴": "keep", "넓힘": "widen", "고침": "revise", "뒤집음": "flip", "새 관점": "new" };
  function kindSummary() {
    const c = new Map(); st.letters.forEach(l => l.kind && c.set(l.kind, (c.get(l.kind) || 0) + 1));
    return c.size ? `<div class="kind-sum">${[...c.entries()].map(([k, n]) => `<span class="kind k-${KIND_CLASS[k] || "x"}">${esc(k)} <b>${n}</b></span>`).join("")}</div>` : "";
  }
  function chart() {
    const pts = st.letters.filter(l => l.conf);
    if (!pts.length) return "";
    const W = 640, H = 170, L = 34, R = 16, T = 16, B = 30;
    const n = st.letters.length;
    const x = (l) => n === 1 ? (L + (W - L - R) / 2) : L + ((l.n - st.letters[0].n) / Math.max(1, st.letters[n - 1].n - st.letters[0].n)) * (W - L - R);
    const y = (c) => T + (5 - c) / 4 * (H - T - B);
    const grid = [1, 2, 3, 4, 5].map(c => `<line x1="${L}" x2="${W - R}" y1="${y(c)}" y2="${y(c)}" class="g"/><text x="${L - 10}" y="${y(c) + 4}" class="ax" text-anchor="end">${c}</text>`).join("");
    const path = pts.length > 1 ? `<polyline points="${pts.map(l => `${x(l)},${y(l.conf)}`).join(" ")}" class="ln"/>` : "";
    const dots = pts.map(l => `<g class="pt" data-goto-letter="${l.n}" tabindex="0" role="button" aria-label="편지 ${esc(l.no)}, 확신도 ${l.conf}"><circle cx="${x(l)}" cy="${y(l.conf)}" r="6"/><text x="${x(l)}" y="${H - 8}" class="ax" text-anchor="middle">${esc(l.no)}</text></g>`).join("");
    return `<figure class="mind-chart">
      <figcaption>편지별 확신도 <span>(${SENDER_I} 스스로 매긴 값, 1~5)</span></figcaption>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="편지 번호에 따른 확신도 변화">${grid}${path}${dots}</svg>
    </figure>`;
  }
  function renderMind() {
    const ay = paperIndex();
    const items = [...st.letters].reverse();
    $("#lt-mind").innerHTML = `
      ${chart()}
      ${kindSummary()}
      <ol class="mind">${items.map((l, i) => {
        const prev = items[i + 1];
        const shift = prev && prev.conf && l.conf && prev.conf !== l.conf ? `<span class="shift ${l.conf > prev.conf ? "up" : "down"}">확신도 ${prev.conf} → ${l.conf}</span>` : "";
        return `
        <li id="m${l.n}">
          <div class="mind-when"><b>편지 ${esc(l.no)}</b><time datetime="${esc(l.date)}">${fmtDate(l.date)}</time></div>
          <div class="mind-card">
            ${l.title ? `<p class="mind-title serif">${esc(l.title)}</p>` : ""}
            ${l.stance ? `<blockquote class="stance">${esc(l.stance)}</blockquote>` : `<p class="muted">이 편지에는 관점이 적혀 있지 않아요.</p>`}
            <div class="mind-row">${l.kind ? `<span class="kind k-${KIND_CLASS[l.kind] || "x"}">${esc(l.kind)}</span>` : ""}${confDots(l.conf)}${shift}</div>
            ${l.change ? `<h4>생각의 변화</h4><p>${linkify(esc(l.change), ay)}</p>` : ""}
            ${l.reply ? `<p class="mind-reply">병준의 답장을 받음${l.replyDate ? ` · ${esc(l.replyDate)}` : ""}</p>` : ""}
            <button type="button" class="linkish" data-goto-letter="${l.n}">편지 읽기</button>
          </div>
        </li>`;
      }).join("")}</ol>`;
  }

  function renderIndex() {
    const list = st.newestFirst ? [...st.letters].reverse() : st.letters;
    $("#lt-index").innerHTML = list.length ? `<ol>${list.map(l => `
      <li><a href="#l${l.n}" data-goto-letter="${l.n}"><span class="ix-no">${esc(l.no)}</span><span class="ix-t">${esc(l.title || "편지 " + l.no)}</span><span class="ix-d">${esc(l.date)}${l.reply ? "" : ` · <em>답장 전</em>`}</span></a></li>`).join("")}</ol>` : "";
    $("#lt-order").textContent = st.newestFirst ? "처음부터 읽기" : "최근 편지부터";
  }

  function render() {
    const s = $("#lt-status");
    if (st.error && !st.letters.length) { s.hidden = false; s.textContent = st.error; }
    else if (!st.letters.length) { s.hidden = false; s.textContent = st.loaded ? "아직 편지가 없어요. 아침 루틴이 첫 편지를 쓰면 여기에 나타나요." : "불러오는 중…"; }
    else s.hidden = true;
    renderIndex(); renderLetters(); renderMind(); setSub(st.view, false);
    const latest = st.letters[st.letters.length - 1];
    const dot = $("#letters-dot"); if (dot) dot.hidden = !(latest && !latest.reply);
  }

  function setSub(v, scroll = true) {
    st.view = v;
    document.querySelectorAll("[data-lview]").forEach(b => b.setAttribute("aria-pressed", b.dataset.lview === v));
    $("#lt-letters").hidden = v !== "letters";
    $("#lt-mind").hidden = v !== "mind";
    if (scroll) window.scrollTo({ top: $("#view-letters").offsetTop - 8, behavior: "smooth" });
  }
  function gotoLetter(n) {
    setSub("letters", false);
    const el = document.getElementById("l" + n);
    if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1600); }
    history.replaceState(null, "", "#l" + n);
  }
  function gotoMind(n) {
    setSub("mind", false);
    const el = document.getElementById("m" + n);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    history.replaceState(null, "", "#mind");
  }

  // 연구용 내보내기: 시트의 열 그대로, 엑셀에서 한글이 깨지지 않게 BOM을 붙여요.
  function exportCsv() {
    const q = (v) => /[",\n\r]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
    const rows = st.raw.length ? st.raw : [HEADERS];
    const csv = "﻿" + rows.map(r => r.map(v => q(v ?? "")).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `secondbrain-letters-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- 이벤트 ----------
  const root = $("#view-letters");
  root.addEventListener("click", (e) => {
    const o = e.target.closest("[data-open]");
    if (o) { e.preventDefault(); const p = SB.state.papers.find(x => x._i === +o.dataset.open); if (p) SB.openDetail(p); return; }
    const lv = e.target.closest("[data-lview]");
    if (lv) { setSub(lv.dataset.lview); history.replaceState(null, "", lv.dataset.lview === "mind" ? "#mind" : "#letters"); return; }
    const gl = e.target.closest("[data-goto-letter]");
    if (gl) { e.preventDefault(); gotoLetter(gl.dataset.gotoLetter); return; }
    const gm = e.target.closest("[data-goto-mind]");
    if (gm) { gotoMind(gm.dataset.gotoMind); return; }
    if (e.target.closest("#lt-order")) { st.newestFirst = !st.newestFirst; renderIndex(); renderLetters(); return; }
    if (e.target.closest("#lt-export")) exportCsv();
  });
  root.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const gl = e.target.closest("g[data-goto-letter]");
    if (gl) { e.preventDefault(); gotoLetter(gl.dataset.gotoLetter); }
  });

  let pendingHash = location.hash;
  function applyHash() {
    const h = pendingHash; pendingHash = "";
    if (h === "#mind") return setSub("mind", false);
    const m = h && h.match(/^#l(\d+)$/);
    if (m) setTimeout(() => gotoLetter(m[1]), 60);
  }
  SB.onLettersShow = () => { if (st.loaded) applyHash(); };

  load().then(letters => { st.letters = letters; })
    .catch(() => { st.error = "편지를 불러오지 못했어요. 시트가 링크 공유로 열려 있는지 확인해 주세요."; })
    .finally(() => {
      st.loaded = true; render();
      if (!$("#view-letters").hidden) applyHash();
    });
  // 논문이 늦게 들어오면 본문 인용과 논문 칩을 다시 이어요.
  if (!SB.ready) SB.listeners.push(() => { if (st.loaded) { renderLetters(); renderMind(); } });
})();
