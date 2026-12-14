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
    "지금의 관점": "stance", "확신도": "confidence", "관련 논문 DOI": "dois", "변화 유형": "kind",
    // 생각의 궤적 지표 (체텔이 편지마다 스스로 적는 값)
    "답장에 대한 태도": "attitude", "생각을 흔든 것": "mover", "흔든 근거": "moverWhy",
    "내려놓은 생각": "dropped", "새로 붙든 생각": "adopted", "남은 긴장·미해결 질문": "tension",
    "다룬 이론 갈래": "branches", "새 개념": "concepts", "관점별 확신도": "stanceConf"
  };
  const HEADERS = Object.keys(FIELDS);
  const SENDER = CFG.LETTER_SENDER || "세컨브레인";
  const SC = SENDER.charCodeAt(SENDER.length - 1);
  const SB_JONG = SC >= 0xAC00 && SC <= 0xD7A3 ? (SC - 0xAC00) % 28 !== 0 : false;
  const SENDER_I = SENDER + (SB_JONG ? "이" : "가");
  const hEl = document.querySelector(".lt-h"); if (hEl) hEl.textContent = `${SENDER}${SB_JONG ? "과" : "와"}의 서신`;
  const st = { letters: [], raw: [], view: "letters", newestFirst: true, loaded: false, error: "" };

  const splitItems = (v) => String(v || "").split(/\s*[;\n]\s*/).map(x => x.trim()).filter(x => x && !/^없음/.test(x));
  const NONE_RE = /^\s*(없음|-)?\s*(\(.*\))?\s*$/;
  const has = (v) => v && !NONE_RE.test(v);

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
      l.branchSelf = splitItems(String(l.branches || "").replace(/,/g, ";"));
      l.conceptList = splitItems(l.concepts);
      l.stanceConfs = splitItems(l.stanceConf).map(x => {
        const m = x.match(/^(.*?)\s*[=:]\s*([1-5](?:\.\d+)?)\s*$/);
        if (!m) return null;
        const key = m[1].trim(), id = key.replace(/\s*[(（].*$/, "").trim() || key;
        const nm = (key.match(/[(（]([^)）]+)[)）]/) || [])[1];
        return { id, name: nm ? nm.trim() : id, v: parseFloat(m[2]) };
      }).filter(Boolean);
      l.chars = String(l.letter || "").replace(/\s+/g, "").length;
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

  // ---------- 답장 쓰기 ----------
  // 사이트에서 쓴 답장은 Apps Script 웹앱(CFG.REPLY_ENDPOINT)을 거쳐 시트 F열(병준의 답장)과 G열(답장 날짜)에 적혀요.
  // 웹앱은 비밀 문구가 맞을 때만 적고, 문구는 이 기기의 브라우저에만 기억해요.
  const ENDPOINT = String(CFG.REPLY_ENDPOINT || "").trim();
  const MAX_REPLY = 5000;
  const store = {
    get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
    set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} }
  };
  const SECRET_KEY = "sb-reply-secret";
  const draftKey = (n) => "sb-reply-draft-" + n;
  function replyForm(l, appending) {
    const hasSecret = !!store.get(SECRET_KEY);
    const draft = store.get(draftKey(l.n));
    const off = !ENDPOINT;
    return `
      <form class="lt-form" data-reply-no="${esc(l.no)}" data-reply-n="${l.n}" novalidate>
        <label class="sr" for="rp-${l.n}">${appending ? "덧붙일 답장" : "답장"}</label>
        <textarea id="rp-${l.n}" name="reply" rows="${appending ? 4 : 7}" maxlength="${MAX_REPLY}" ${off ? "disabled" : ""}
          placeholder="${appending ? "덧붙일 말을 써 주세요. 앞의 답장 아래에 날짜와 함께 이어 적혀요." : `${SENDER}에게 쓰는 답장. 동의든 반박이든 좋아요.`}">${esc(draft)}</textarea>
        <div class="lt-form-row">
          <span class="lt-count" aria-live="polite">${draft.length.toLocaleString()} / ${MAX_REPLY.toLocaleString()}</span>
          <span class="lt-form-act">
            ${hasSecret || off ? "" : `<label class="sr" for="rs-${l.n}">비밀 문구</label><input id="rs-${l.n}" type="password" name="secret" class="lt-secret" placeholder="비밀 문구" autocomplete="current-password">`}
            <button type="submit" class="btn primary" ${off ? "disabled" : ""}>${appending ? "덧붙여 보내기" : "답장 보내기"}</button>
          </span>
        </div>
        <p class="lt-form-msg" role="status">${off ? "아직 답장 창구가 연결되지 않았어요. 연결되면 여기서 바로 보낼 수 있어요." : ""}</p>
        ${hasSecret && !off ? `<button type="button" class="linkish lt-forget" data-forget-secret>이 기기에서 비밀 문구 지우기</button>` : ""}
      </form>`;
  }
  const ERR = {
    secret: "비밀 문구가 맞지 않아요. 다시 입력해 주세요.",
    locked: "비밀 문구가 여러 번 틀려서 한 시간 동안 답장을 받지 않아요.",
    no_secret: "답장 창구에 비밀 문구가 아직 설정되지 않았어요.",
    too_long: `답장이 너무 길어요. ${MAX_REPLY.toLocaleString()}자 안으로 줄여 주세요.`,
    empty: "답장이 비어 있어요.",
    not_found: "시트에서 이 편지를 찾지 못했어요.",
    no: "편지 번호가 이상해요.",
    server: "시트에 적다가 문제가 생겼어요. 잠시 뒤 다시 해 주세요."
  };
  async function sendReply(form) {
    const n = +form.dataset.replyN, no = form.dataset.replyNo;
    const ta = form.querySelector("textarea"), msg = form.querySelector(".lt-form-msg");
    const btn = form.querySelector("button[type=submit]"), sIn = form.querySelector(".lt-secret");
    const text = ta.value.replace(/\r\n?/g, "\n").trim();
    const secret = sIn ? sIn.value.trim() : store.get(SECRET_KEY);
    msg.className = "lt-form-msg";
    if (!text) { msg.textContent = ERR.empty; ta.focus(); return; }
    if (text.length > MAX_REPLY) { msg.textContent = ERR.too_long; return; }
    if (!secret) { msg.textContent = "비밀 문구를 입력해 주세요."; sIn && sIn.focus(); return; }
    btn.disabled = true; msg.textContent = "보내는 중…";
    let data = null;
    try {
      const res = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ secret, no, reply: text }) });
      data = await res.json();
    } catch {
      btn.disabled = false; msg.className = "lt-form-msg err";
      msg.textContent = "보내지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요. 쓴 글은 이 기기에 남아 있어요.";
      return;
    }
    if (!data || !data.ok) {
      btn.disabled = false; msg.className = "lt-form-msg err";
      if (data && (data.error === "secret" || data.error === "locked")) store.set(SECRET_KEY, "");
      msg.textContent = ERR[data && data.error] || ERR.server;
      if (data && data.error === "secret") { renderLetters(); const again = document.querySelector(`form[data-reply-n="${n}"] .lt-form-msg`); if (again) { again.className = "lt-form-msg err"; again.textContent = ERR.secret; } }
      return;
    }
    store.set(SECRET_KEY, secret); store.set(draftKey(n), "");
    const l = st.letters.find(x => x.n === n);
    if (l) { l.reply = data.reply || text; if (!l.replyDate) l.replyDate = data.date || ""; }
    st.flash = { n, msg: data.appended ? "덧붙인 말을 보냈어요." : `답장을 보냈어요. 내일 아침 ${SENDER_I} 답해요.` };
    renderIndex(); renderLetters(); renderMind();
    const dot = $("#letters-dot"); const latest = st.letters[st.letters.length - 1]; if (dot) dot.hidden = !(latest && !latest.reply);
  }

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
      const flash = st.flash && st.flash.n === l.n ? `<p class="lt-form-msg ok" role="status">${esc(st.flash.msg)}</p>` : "";
      const reply = waiting ? `
        <div class="lt-reply pending">
          <p class="lt-from">병준의 답장</p>
          ${l === latest ? `<p class="muted">답장을 보내면 다음 날 아침 ${SENDER_I} 자기 브레인에 쌓인 논문과 생각에 기대어 다시 답해요. 채팅으로 답해도 돼요.</p>${replyForm(l)}`
            : `<p class="muted">이 편지에는 답장이 없었어요.</p><details class="lt-more"><summary>지금 답장 쓰기</summary>${replyForm(l)}</details>`}
          ${flash}
        </div>` : `
        <div class="lt-reply">
          <p class="lt-from">병준의 답장${l.replyDate ? `<span>${fmtDate(l.replyDate)}</span>` : ""}</p>
          <div class="lt-reply-body">${paras(l.reply, ay)}</div>
          ${flash}
          <details class="lt-more"><summary>답장 덧붙이기</summary>${replyForm(l, true)}</details>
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
  // 관점별 선 색 (갈래 색과 겹치지 않게 따로)
  const LINE_COLORS = ["#e8c872", "#4fd1b0", "#b39cff", "#f5b056", "#ff8fa3", "#7cc4ff"];
  function lineChart() {
    const letters = st.letters;
    if (!letters.some(l => l.conf || l.stanceConfs.length)) return "";
    const W = 640, H = 190, L = 34, R = 16, T = 16, B = 30;
    const first = letters[0].n, last = letters[letters.length - 1].n;
    const x = (n) => first === last ? (L + (W - L - R) / 2) : L + ((n - first) / (last - first)) * (W - L - R);
    const y = (c) => T + (5 - c) / 4 * (H - T - B);
    const grid = [1, 2, 3, 4, 5].map(c => `<line x1="${L}" x2="${W - R}" y1="${y(c)}" y2="${y(c)}" class="g"/><text x="${L - 10}" y="${y(c) + 4}" class="ax" text-anchor="end">${c}</text>`).join("");
    const xs = letters.map(l => `<text x="${x(l.n)}" y="${H - 8}" class="ax" text-anchor="middle">${esc(l.no)}</text>`).join("");
    // 관점별 선
    const ids = [], names = new Map(), series = new Map();
    letters.forEach(l => l.stanceConfs.forEach(sc => {
      if (!series.has(sc.id)) { series.set(sc.id, []); ids.push(sc.id); }
      series.get(sc.id).push({ n: l.n, v: sc.v }); names.set(sc.id, sc.name);
    }));
    const lines = ids.map((id, i) => {
      const c = LINE_COLORS[(i + 1) % LINE_COLORS.length], pts = series.get(id);
      return `${pts.length > 1 ? `<polyline points="${pts.map(p => `${x(p.n)},${y(p.v)}`).join(" ")}" class="ln2" style="stroke:${c}"/>` : ""}${pts.map(p => `<circle cx="${x(p.n)}" cy="${y(p.v)}" r="4" class="pt2" style="fill:${c}"><title>${esc(names.get(id))} ${p.v}</title></circle>`).join("")}`;
    }).join("");
    const pts = letters.filter(l => l.conf);
    const path = pts.length > 1 ? `<polyline points="${pts.map(l => `${x(l.n)},${y(l.conf)}`).join(" ")}" class="ln"/>` : "";
    const dots = pts.map(l => `<g class="pt" data-goto-letter="${l.n}" tabindex="0" role="button" aria-label="편지 ${esc(l.no)}, 전체 확신도 ${l.conf}"><circle cx="${x(l.n)}" cy="${y(l.conf)}" r="6"/></g>`).join("");
    const legend = `<div class="mc-legend"><span><i style="background:${LINE_COLORS[0]}"></i>전체 확신도</span>${ids.map((id, i) => `<span><i style="background:${LINE_COLORS[(i + 1) % LINE_COLORS.length]}"></i>${esc(id)}${names.get(id) !== id ? ` · ${esc(names.get(id))}` : ""}</span>`).join("")}</div>`;
    return `<figure class="mind-chart">
      <figcaption>확신도 추이 <span>전체와 관점별, 1~5</span></figcaption>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="편지 번호에 따른 확신도 변화">${grid}${xs}${lines}${path}${dots}</svg>
      ${legend}
    </figure>`;
  }
  // 분포 막대: [이름, 수, 클래스]
  function distBars(title, sub, rows, empty) {
    const total = rows.reduce((a, r) => a + r[1], 0);
    return `<figure class="mind-chart dist">
      <figcaption>${title} <span>${sub}</span></figcaption>
      ${total ? `<ul class="dbars">${rows.map(([k, n, cls]) => `<li><span class="dk">${esc(k)}</span><span class="db"><i class="${cls || ""}" style="width:${total ? (n / total * 100).toFixed(1) : 0}%"></i></span><b>${n}</b><small>${total ? Math.round(n / total * 100) : 0}%</small></li>`).join("")}</ul>` : `<p class="muted small">${empty}</p>`}
    </figure>`;
  }
  // 편지마다 다룬 이론 갈래. 체텔이 적은 값이 없으면 함께 읽은 논문의 갈래에서 추려요.
  function branchesOf(l) {
    if (l.branchSelf.length) return { list: l.branchSelf, derived: false };
    const set = new Set();
    l.doiList.forEach(d => { const p = SB.byDoi && SB.byDoi.get(d.toLowerCase()); if (p) p.branchList.forEach(b => set.add(b)); });
    return { list: [...set], derived: true };
  }
  function metrics() {
    const ls = st.letters;
    const kinds = new Map(), att = new Map(), mov = new Map(), br = new Map(), seenC = new Set();
    let revised = 0, newConcepts = 0, replies = 0, anyDerived = false;
    const perLetter = ls.map(l => {
      if (l.kind) kinds.set(l.kind, (kinds.get(l.kind) || 0) + 1);
      if (/^(고침|뒤집음)$/.test(l.kind || "")) revised++;
      if (l.attitude) att.set(l.attitude, (att.get(l.attitude) || 0) + 1);
      if (has(l.mover)) mov.set(l.mover, (mov.get(l.mover) || 0) + 1);
      if (l.reply) replies++;
      const b = branchesOf(l); if (b.derived && b.list.length) anyDerived = true;
      b.list.forEach(x => br.set(x, (br.get(x) || 0) + 1));
      let fresh = 0; l.conceptList.forEach(c => { const k = c.toLowerCase(); if (!seenC.has(k)) { seenC.add(k); fresh++; } });
      newConcepts += fresh;
      return { l, branches: b, fresh, cum: seenC.size, refs: l.doiList.length };
    });
    const mentions = [...br.values()].reduce((a, n) => a + n, 0);
    const top = [...br.entries()].sort((a, b) => b[1] - a[1])[0];
    let evenness = null;
    if (br.size > 1) { const H = [...br.values()].reduce((a, n) => { const p = n / mentions; return a - p * Math.log(p); }, 0); evenness = H / Math.log(br.size); }
    return { kinds, att, mov, br, revised, newConcepts, replies, perLetter, mentions, top, evenness, anyDerived };
  }
  function branchGrid(m) {
    const names = [...m.br.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    if (!names.length) return "";
    return `<figure class="mind-chart">
      <figcaption>이론 갈래의 폭과 쏠림 <span>편지마다 다룬 갈래${m.anyDerived ? ", 비어 있는 편지는 함께 읽은 논문의 갈래로 채움" : ""}</span></figcaption>
      <div class="bg-stats">
        <span>다룬 갈래 <b>${m.br.size}</b>개</span>
        ${m.top ? `<span>가장 많이 다룬 갈래 <b>${esc(m.top[0])}</b> ${Math.round(m.top[1] / m.mentions * 100)}%</span>` : ""}
        ${m.evenness != null ? `<span>고르게 퍼진 정도 <b>${m.evenness.toFixed(2)}</b> <small>(0에 가까우면 한 갈래로 쏠림, 1이면 고르게)</small></span>` : ""}
      </div>
      <div class="bgrid-wrap"><table class="bgrid">
        <thead><tr><th scope="col">갈래</th>${m.perLetter.map(r => `<th scope="col">${esc(r.l.no)}</th>`).join("")}<th scope="col">합</th></tr></thead>
        <tbody>${names.map(b => `<tr><th scope="row"><i style="background:${SB.branchColor(b)}"></i>${esc(b)}</th>${m.perLetter.map(r => {
          const on = r.branches.list.includes(b);
          return `<td>${on ? `<span class="cell${r.branches.derived ? " d" : ""}" style="--c:${SB.branchColor(b)}" title="편지 ${esc(r.l.no)}: ${esc(b)}"></span>` : ""}</td>`;
        }).join("")}<td class="num">${m.br.get(b)}</td></tr>`).join("")}</tbody>
      </table></div>
    </figure>`;
  }
  function perLetterTable(m) {
    return `<figure class="mind-chart">
      <figcaption>편지별 수치 <span>시간순</span></figcaption>
      <div class="bgrid-wrap"><table class="ptable">
        <thead><tr><th>편지</th><th>확신도</th><th>변화 유형</th><th>답장에 대한 태도</th><th>흔든 것</th><th>새 개념</th><th>갈래 수</th><th>인용 논문</th><th>글자 수</th></tr></thead>
        <tbody>${m.perLetter.map(r => `<tr>
          <td><button type="button" class="linkish" data-goto-letter="${r.l.n}">${esc(r.l.no)}</button></td>
          <td class="num">${r.l.conf ?? ""}</td><td>${esc(r.l.kind || "")}</td><td>${esc(r.l.attitude || "")}</td><td>${esc(has(r.l.mover) ? r.l.mover : "")}</td>
          <td class="num">${r.fresh}<small> / 누적 ${r.cum}</small></td><td class="num">${r.branches.list.length}</td><td class="num">${r.refs}</td><td class="num">${r.l.chars.toLocaleString()}</td>
        </tr>`).join("")}</tbody>
      </table></div>
    </figure>`;
  }
  function renderMind() {
    const ay = paperIndex();
    if (!st.letters.length) { $("#lt-mind").innerHTML = ""; return; }
    const m = metrics();
    const latest = st.letters[st.letters.length - 1];
    const KIND_ORDER = ["기준선", "지킴", "넓힘", "고침", "뒤집음", "새 관점"];
    const ATT_ORDER = ["동의", "부분 동의", "반박", "되물음"];
    const attRows = ATT_ORDER.map(k => [k, m.att.get(k) || 0, "a-" + ATT_ORDER.indexOf(k)]).concat([...m.att.keys()].filter(k => !ATT_ORDER.includes(k) && k !== "답장 없음").map(k => [k, m.att.get(k), ""]));
    const noReply = m.att.get("답장 없음") || 0;
    const stat = (k, v, u) => `<div class="mstat"><span>${k}</span><b>${v}</b>${u ? `<small>${u}</small>` : ""}</div>`;
    const item = (label, v, ay2) => has(v) ? `<div class="q-item"><dt>${label}</dt><dd>${linkify(esc(v), ay2).replace(/\n/g, "<br>")}</dd></div>` : "";
    $("#lt-mind").innerHTML = `
      <p class="mind-note">여기 지표는 모두 ${SENDER_I} 편지를 쓸 때 스스로 매기고 적은 값이에요. 글자 수, 인용 논문 수, 새 개념의 누적처럼 셀 수 있는 것만 사이트가 세요.</p>
      <h3 class="mind-h">정량 지표</h3>
      <div class="mstats">
        ${stat("편지", st.letters.length, "통")}
        ${stat("받은 답장", m.replies, "통")}
        ${stat("지금 확신도", latest.conf ? latest.conf + "/5" : "–", "")}
        ${stat("스스로 고친 횟수", m.revised, "고침·뒤집음")}
        ${stat("새 개념", m.newConcepts, "누적")}
        ${stat("다룬 이론 갈래", m.br.size, "갈래")}
      </div>
      ${lineChart()}
      <div class="mind-two">
        ${distBars("변화 유형 분포", "편지마다 하나", KIND_ORDER.map(k => [k, m.kinds.get(k) || 0, "k-" + (KIND_CLASS[k] || "x")]).filter(r => r[1] || ["기준선", "지킴", "넓힘", "고침"].includes(r[0])), "아직 기록이 없어요.")}
        ${distBars("답장에 대한 태도", noReply ? `답장 없이 쓴 편지 ${noReply}통은 뺌` : "선생님 답장을 받은 편지만", attRows, "아직 답장을 받고 쓴 편지가 없어요.")}
        ${distBars("생각을 흔든 것", "편지마다 가장 크게 흔든 것 하나", ["선생님 답장", "논문", "스스로 성찰"].map((k, i) => [k, m.mov.get(k) || 0, "m-" + i]), "아직 기록이 없어요.")}
      </div>
      ${branchGrid(m)}
      ${perLetterTable(m)}
      <h3 class="mind-h">정성 기록 <span>시간순</span></h3>
      <ol class="mind">${m.perLetter.map((r, i) => {
        const l = r.l, prev = i ? m.perLetter[i - 1].l : null;
        const shift = prev && prev.conf && l.conf && prev.conf !== l.conf ? `<span class="shift ${l.conf > prev.conf ? "up" : "down"}">확신도 ${prev.conf} → ${l.conf}</span>` : "";
        return `
        <li id="m${l.n}">
          <div class="mind-when"><b>편지 ${esc(l.no)}</b><time datetime="${esc(l.date)}">${fmtDate(l.date)}</time></div>
          <div class="mind-card">
            ${l.title ? `<p class="mind-title serif">${esc(l.title)}</p>` : ""}
            ${l.stance ? `<blockquote class="stance"><span class="sr">핵심 주장: </span>${esc(l.stance)}</blockquote>` : `<p class="muted">이 편지에는 핵심 주장이 적혀 있지 않아요.</p>`}
            <div class="mind-row">${l.kind ? `<span class="kind k-${KIND_CLASS[l.kind] || "x"}">${esc(l.kind)}</span>` : ""}${confDots(l.conf)}${shift}${l.attitude ? `<span class="att">${l.attitude === "답장 없음" ? "답장 없이 씀" : "답장에 " + esc(l.attitude)}</span>` : ""}</div>
            <dl class="q-list">
              ${has(l.mover) ? `<div class="q-item"><dt>생각을 흔든 것</dt><dd><b>${esc(l.mover)}</b>${has(l.moverWhy) ? ` · ${linkify(esc(l.moverWhy), ay)}` : ""}</dd></div>` : ""}
              ${item("내려놓은 생각", l.dropped, ay)}
              ${item("새로 붙든 생각", l.adopted, ay)}
              ${item("남은 긴장·미해결 질문", l.tension, ay)}
              ${item("생각의 변화", l.change, ay)}
              ${r.branches.list.length ? `<div class="q-item"><dt>다룬 이론 갈래</dt><dd class="chips">${r.branches.list.map(b => `<span class="badge br" style="--c:${SB.branchColor(b)}">${esc(b)}</span>`).join("")}</dd></div>` : ""}
              ${l.conceptList.length ? `<div class="q-item"><dt>새 개념</dt><dd class="chips">${l.conceptList.map(c => `<span class="cpt">${esc(c)}</span>`).join("")}</dd></div>` : ""}
            </dl>
            ${l.reply ? `<p class="mind-reply">이 편지에 병준의 답장을 받음${l.replyDate ? ` · ${esc(l.replyDate)}` : ""}</p>` : ""}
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

  // 연구용 내보내기는 비밀 문구를 아는 사람만 해요. 문구는 답장 창구(Apps Script)가 확인해요.
  // 확인만 하고 시트에는 아무것도 적지 않아요.
  async function checkSecret(secret) {
    if (!ENDPOINT) return "no_endpoint";
    try {
      const res = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ secret, action: "check" }) });
      const data = await res.json();
      if (data && data.ok) return "ok";
      // 예전 배포본은 check를 몰라 번호 확인에서 멈춰요. 그 단계까지 갔다면 문구는 맞은 거예요.
      if (data && ["no", "empty", "not_found"].includes(data.error)) return "ok";
      return (data && data.error) || "server";
    } catch { return "network"; }
  }
  const EXPORT_ERR = {
    secret: "비밀 문구가 맞지 않아요.",
    locked: "비밀 문구가 여러 번 틀려서 한 시간 동안 확인하지 않아요.",
    no_secret: "비밀 문구가 아직 설정되지 않았어요.",
    no_endpoint: "비밀 문구를 확인할 창구가 연결되지 않았어요.",
    network: "확인하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.",
    server: "확인하다가 문제가 생겼어요. 잠시 뒤 다시 해 주세요."
  };
  function exportMsg(text, cls) { const m = $("#lt-export-msg"); if (m) { m.className = "lt-form-msg" + (cls ? " " + cls : ""); m.textContent = text; } }
  function showExportForm(show) {
    const f = $("#lt-export-form"), b = $("#lt-export"); if (!f) return;
    f.hidden = !show; if (b) b.setAttribute("aria-expanded", String(show));
    if (show) { const i = $("#lt-export-secret"); if (i) { i.value = ""; i.focus(); } }
  }
  async function requestExport() {
    const saved = store.get(SECRET_KEY);
    const f = $("#lt-export-form");
    if (!saved) { showExportForm(f ? f.hidden : true); exportMsg(""); return; }
    showExportForm(false);
    const btn = $("#lt-export"); if (btn) btn.disabled = true;
    const r = await checkSecret(saved);
    if (btn) btn.disabled = false;
    if (r === "ok") { exportCsv(); return; }
    if (r === "secret" || r === "locked") store.set(SECRET_KEY, "");
    showExportForm(true); exportMsg(EXPORT_ERR[r] || EXPORT_ERR.server, "err");
  }
  async function submitExport(form) {
    const i = form.querySelector("#lt-export-secret"), b = form.querySelector("button[type=submit]");
    const secret = i ? i.value.trim() : "";
    if (!secret) { exportMsg("비밀 문구를 입력해 주세요."); i && i.focus(); return; }
    b.disabled = true; exportMsg("확인하는 중…");
    const r = await checkSecret(secret);
    b.disabled = false;
    if (r !== "ok") { exportMsg(EXPORT_ERR[r] || EXPORT_ERR.server, "err"); if (i) { i.value = ""; i.focus(); } return; }
    store.set(SECRET_KEY, secret);
    exportCsv(); showExportForm(false); exportMsg("");
    renderLetters();
  }

  // 시트의 열 그대로, 엑셀에서 한글이 깨지지 않게 BOM을 붙여요.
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
    if (e.target.closest("#lt-export")) { requestExport(); return; }
    if (e.target.closest("[data-forget-secret]")) { store.set(SECRET_KEY, ""); st.flash = null; renderLetters(); }
  });
  root.addEventListener("submit", (e) => {
    if (e.target.id === "lt-export-form") { e.preventDefault(); submitExport(e.target); return; }
    const f = e.target.closest("form.lt-form"); if (!f) return;
    e.preventDefault(); sendReply(f);
  });
  root.addEventListener("input", (e) => {
    const ta = e.target.closest("form.lt-form textarea"); if (!ta) return;
    const f = ta.closest("form"); store.set(draftKey(f.dataset.replyN), ta.value);
    const c = f.querySelector(".lt-count"); if (c) c.textContent = `${ta.value.length.toLocaleString()} / ${MAX_REPLY.toLocaleString()}`;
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
