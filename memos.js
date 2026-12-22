// 병준의 메모상자 (루만식 체텔카스텐)
// 시트 「메모상자」·「메모 색인」·「체텔의 메모 응답」 탭을 읽어, 병준이 자기 말로 쓴 메모를
// 폴게첼 번호(1, 1a, 1a1, 1b, 2 …)로 꽂고, 메모끼리 잇고, 색인과 허브(구조 메모)로 찾아 들어가게 해요.
// 쓰기는 관리 잠금(서신 비밀 문구)을 푼 기기에서만, 답장 창구(Apps Script)의 memo_save·memo_decide로 해요.
// 체텔은 메모를 대신 쓰거나 고치지 않아요. 다음 날 아침 「체텔의 메모 응답」 탭에 연결 제안·긴장·질문만 적고,
// 연결 제안은 병준이 수락해야 링크가 돼요.
(function () {
  "use strict";
  const CFG = window.SECOND_BRAIN_CONFIG || {};
  const SB = window.SB;
  const $ = (s) => document.querySelector(s);
  const esc = SB.esc;
  const view = $("#view-memos");
  if (!view) return;

  const MEMO_FIELDS = {
    "번호": "id", "종류": "kind", "한 줄 요지": "title", "메모": "body", "출처 DOI": "sources", "출처 대목": "sourceNote",
    "이어진 메모": "links", "관련 논문 DOI": "related", "색인어": "keywords", "구조 순서": "outline",
    "놓인 자리": "where", "쓴 날짜": "date", "고친 날짜": "edited"
  };
  const RESP_FIELDS = {
    "응답 ID": "sid", "날짜": "date", "메모 번호": "memo", "종류": "kind", "대상": "target", "내용": "text",
    "근거": "basis", "상태": "state", "처리 날짜": "done"
  };
  const INDEX_FIELDS = { "색인어": "kw", "진입 메모": "ids", "개념 묶음": "group", "고친 날짜": "date" };
  const KIND_LABEL = { "생각": "생각 메모", "문헌": "문헌 메모", "구조": "구조 메모(허브)" };
  const st = { memos: [], byId: new Map(), index: [], resp: [], loaded: false, err: "", sel: "", mode: "home", q: "", draft: null, flash: "" };

  // ---------- 폴게첼 번호 (reply.gs와 같은 규칙) ----------
  const segs = (id) => String(id).match(/\d+|[a-z]+/g) || [];
  const isNum = (s) => /^\d+$/.test(s);
  function inc(seg) {
    if (isNum(seg)) return String(Number(seg) + 1);
    const c = seg.split("");
    for (let i = c.length - 1; i >= 0; i--) {
      if (c[i] !== "z") { c[i] = String.fromCharCode(c[i].charCodeAt(0) + 1); return c.join(""); }
      c[i] = "a";
    }
    return "a" + c.join("");
  }
  const firstChild = (id) => { const s = segs(id); return id + (isNum(s[s.length - 1]) ? "a" : "1"); };
  const nextSib = (id) => { const s = segs(id); const last = s.pop(); return s.join("") + inc(last); };
  const parentOf = (id) => { const s = segs(id); s.pop(); return s.join(""); };
  const depth = (id) => segs(id).length - 1;
  function freeChild(id) { let c = firstChild(id); while (st.byId.has(c)) c = nextSib(c); return c; }
  function place(mode, ref) {
    if (mode === "root") {
      let n = 0; st.memos.forEach(m => { if (segs(m.id).length === 1) n = Math.max(n, Number(m.id)); });
      return { id: String(n + 1), where: "새 줄기" };
    }
    if (!st.byId.has(ref)) return null;
    if (mode === "after") { const s = nextSib(ref); return st.byId.has(s) ? { id: freeChild(ref), where: ref + " 다음에 끼워 넣음" } : { id: s, where: ref + " 다음에 이어 씀" }; }
    if (mode === "branch") return { id: freeChild(ref), where: ref + "에서 가지 침" };
    return null;
  }
  function fzCmp(a, b) {
    const A = segs(a), B = segs(b);
    for (let i = 0; i < Math.min(A.length, B.length); i++) {
      if (A[i] === B[i]) continue;
      if (isNum(A[i]) && isNum(B[i])) return Number(A[i]) - Number(B[i]);
      if (!isNum(A[i]) && !isNum(B[i])) return A[i].length - B[i].length || (A[i] < B[i] ? -1 : 1);
      return isNum(A[i]) ? -1 : 1;
    }
    return A.length - B.length;
  }
  const linkId = (s) => { const m = /^\s*([0-9][0-9a-z]*)/.exec(String(s || "")); return m ? m[1] : ""; };
  const list = (s) => String(s || "").split(/\s*[;\n]\s*/).map(x => x.trim()).filter(Boolean);
  const normDoi = (d) => String(d || "").trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").toLowerCase();

  // ---------- 불러오기 ----------
  const gviz = (gid) => `https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.SHEET_ID)}/gviz/tq?tqx=out:csv&headers=1&gid=${encodeURIComponent(gid)}`;
  function toObjs(rows, FIELDS) {
    if (!rows.length) return [];
    const head = rows[0].map(h => FIELDS[String(h).trim().normalize("NFC")] || null);
    return rows.slice(1).map(r => { const o = {}; head.forEach((k, j) => { if (k) o[k] = String(r[j] || "").trim(); }); return o; });
  }
  function toMemo(o) {
    const m = Object.assign({ id: "", kind: "생각", title: "", body: "", sources: "", sourceNote: "", links: "", related: "", keywords: "", outline: "", where: "", date: "", edited: "" }, o);
    m.id = String(m.id || "").trim().toLowerCase();
    if (!KIND_LABEL[m.kind]) m.kind = "생각";
    m.sourceList = list(m.sources).map(normDoi);
    m.relatedList = list(m.related).map(normDoi);
    m.linkList = list(m.links).map(l => ({ id: linkId(l), note: (String(l).match(/\(([^)]*)\)\s*$/) || [])[1] || "" })).filter(l => l.id);
    m.kwList = list(m.keywords);
    return m;
  }
  const fromSheet = (memoRow) => { const o = {}; Object.keys(MEMO_FIELDS).forEach(h => { if (h in memoRow) o[MEMO_FIELDS[h]] = memoRow[h]; }); return toMemo(o); };
  async function load() {
    if (!CFG.SHEET_ID || !CFG.MEMOS_GID) throw new Error("no memos tab");
    const [m, i, r] = await Promise.allSettled([CFG.MEMOS_GID, CFG.MEMO_INDEX_GID, CFG.MEMO_RESP_GID].map(g => g ? SB.fetchText(gviz(g)).then(t => SB.parseCSV(t)) : Promise.resolve([])));
    if (m.status !== "fulfilled") throw m.reason;
    st.memos = toObjs(m.value, MEMO_FIELDS).map(toMemo).filter(x => /^\d/.test(x.id));
    st.index = i.status === "fulfilled" ? toObjs(i.value, INDEX_FIELDS).filter(x => x.kw).map(x => Object.assign(x, { idList: list(x.ids).map(s => s.toLowerCase()) })) : [];
    st.resp = r.status === "fulfilled" ? toObjs(r.value, RESP_FIELDS).filter(x => x.sid && x.memo).map(x => Object.assign(x, { memo: x.memo.toLowerCase() })) : [];
    reindex();
  }
  function reindex() {
    st.memos.sort((a, b) => fzCmp(a.id, b.id));
    st.byId = new Map(st.memos.map(m => [m.id, m]));
    st.back = new Map();
    st.memos.forEach(m => m.linkList.forEach(l => { if (!st.back.has(l.id)) st.back.set(l.id, []); st.back.get(l.id).push(m.id); }));
    // 본문 속 "→3b" 표기도 링크로 셈해요.
    st.memos.forEach(m => inlineRefs(m.body).forEach(id => { if (id !== m.id && !m.linkList.some(l => l.id === id)) { if (!st.back.has(id)) st.back.set(id, []); st.back.get(id).push(m.id); } }));
    st.entryOf = new Map();
    st.index.forEach(x => x.idList.forEach(id => { if (!st.entryOf.has(id)) st.entryOf.set(id, []); st.entryOf.get(id).push(x.kw); }));
  }
  const inlineRefs = (t) => [...String(t || "").matchAll(/(?:→|->)\s*([0-9][0-9a-z]*)/g)].map(x => x[1].toLowerCase());
  const pending = (r) => !r.state || r.state === "제안";
  const pendingFor = (id) => st.resp.filter(r => r.memo === id && pending(r));
  const hasThought = (m) => m.body || m.kind !== "구조";

  // ---------- 그리기 도우미 ----------
  function paperOf(doi) { return SB.byDoi && SB.byDoi.get(normDoi(doi)); }
  function shortCite(p) { return `${SB.shortAuthors ? SB.shortAuthors(p.authors) : p.authors}${p.year ? ` (${p.year})` : ""}`; }
  function paperChip(doi) {
    const p = paperOf(doi);
    if (p) return `<a href="#p${p._i}" class="mz-paper" data-open="${p._i}"><b>${esc(shortCite(p))}</b> ${esc(p.title)}</a>`;
    return `<a href="https://doi.org/${esc(doi)}" class="mz-paper" target="_blank" rel="noopener">doi:${esc(doi)}</a>`;
  }
  function memoLabel(m) { return m.title || (m.body || "").replace(/\s+/g, " ").slice(0, 42) + ((m.body || "").length > 42 ? "…" : ""); }
  function memoLink(id, extra) {
    const m = st.byId.get(id);
    return `<a href="#m-${encodeURIComponent(id)}" class="mz-ref${m && m.kind === "구조" ? " hub" : ""}" data-memo="${esc(id)}"><span class="mz-no">${esc(id)}</span>${m ? esc(memoLabel(m)) : "(없는 번호)"}${extra ? ` <small>${esc(extra)}</small>` : ""}</a>`;
  }
  // 본문: 줄바꿈 그대로, "→3b"는 메모 링크로, 공부노트 용어는 노트로
  function bodyHTML(t) {
    let h = esc(t);
    h = h.replace(/(→|-&gt;)\s*([0-9][0-9a-z]*)/g, (all, arrow, id) => st.byId.has(id.toLowerCase()) ? `<a href="#m-${id}" class="mz-inref" data-memo="${id.toLowerCase()}">→${id}</a>` : all);
    return h;
  }
  const on = () => SB.admin && SB.admin.on();
  // 좁은 화면에서는 옆 칸(줄기 목록)이 위에 쌓이니, 내용 칸으로 내려가요.
  function toMain() { (innerWidth <= 960 ? $("#mz-main") : view).scrollIntoView({ block: "start" }); }
  function setHash(h) { history.replaceState(null, "", location.pathname + location.search + h); }

  // ---------- 옆 칸: 줄기 목록 ----------
  function renderSide() {
    const q = st.q.trim().toLowerCase();
    const hit = (m) => !q || [m.id, m.title, m.body, m.keywords, m.sourceNote].some(x => String(x || "").toLowerCase().includes(q));
    const shown = st.memos.filter(hit);
    $("#mz-count").textContent = st.loaded ? `메모 ${st.memos.filter(m => m.kind !== "구조").length}장 · 허브 ${st.memos.filter(m => m.kind === "구조").length}개 · 링크 ${st.memos.reduce((n, m) => n + m.linkList.length, 0)}개` : "";
    const waiting = st.resp.filter(pending).length;
    $("#mz-inbox-n").textContent = waiting ? String(waiting) : "";
    $("#mz-tree").innerHTML = shown.length ? `<ol>${shown.map(m => `<li style="--d:${Math.min(depth(m.id), 6)}"><a href="#m-${encodeURIComponent(m.id)}" data-memo="${esc(m.id)}" class="${m.kind === "구조" ? "hub" : ""}"${st.sel === m.id && st.mode === "memo" ? ' aria-current="true"' : ""}><span class="mz-no">${esc(m.id)}</span><span class="mz-t">${esc(memoLabel(m) || "(빈 허브)")}</span>${pendingFor(m.id).length ? '<i class="mz-dot" title="체텔의 응답이 와 있어요"></i>' : ""}</a></li>`).join("")}</ol>` : `<p class="muted mz-none">${q ? "찾는 메모가 없어요." : ""}</p>`;
  }

  // ---------- 처음 화면 ----------
  function renderHome() {
    st.mode = "home"; st.sel = "";
    const real = st.memos.filter(m => m.kind !== "구조" && m.body);
    const hubs = st.memos.filter(m => m.kind === "구조");
    const recent = [...real].sort((a, b) => String(b.edited || b.date).localeCompare(String(a.edited || a.date))).slice(0, 5);
    const flow = `<ol class="mz-flow" aria-label="메모에서 연구 주제로">
        <li><b>쓰기</b><span>논문이나 수업에서 걸린 생각 하나를 내 말로</span></li>
        <li><b>이어 쓰기</b><span>메모에서 가지를 쳐 생각을 밀고 나가고, 부딪히는 메모와 잇기</span></li>
        <li><b>체텔이 흔들기</b><span>다음 날 아침 먼 연결, 긴장, 되묻는 질문</span></li>
        <li><b>허브에 모으기</b><span>허브의 연구 질문 아래로 개요를 펼쳐 글 뼈대로</span></li>
      </ol>`;
    $("#mz-main").innerHTML = `
      ${real.length ? "" : `<div class="mz-first">
        <h3 class="serif">메모에서 연구 주제로</h3>
        <p>체텔이 읽은 논문이나 오늘 수업에서 걸린 생각 하나를, 요약 말고 <b>내 생각과 어디서 부딪히는지</b> 내 말로 한 장에 써요. 허브(1~5) 아래로 가지를 치며 쌓이면 연구 질문이 모양을 갖춰요.</p>
        <p><button type="button" class="btn primary" id="mz-first-write">첫 메모 쓰기</button></p>
      </div>`}
      ${flow}
      <h3 class="mz-h">연구 허브 <small>연구 질문 하나에 허브 하나</small></h3>
      <div class="mz-hubs">${hubs.map(h => {
        const n = st.memos.filter(m => isDesc(m.id, h.id)).length;
        return `<div class="mz-hub"><a href="#m-${encodeURIComponent(h.id)}" data-memo="${esc(h.id)}"><span class="mz-no">${esc(h.id)}</span><b>${esc(h.title || "(이름 없는 허브)")}</b></a>
          <p>${h.body ? esc(h.body.slice(0, 120)) + (h.body.length > 120 ? "…" : "") : '<span class="muted">연구 질문이 아직 비어 있어요.</span>'}</p>
          <p class="mz-meta">가지 ${n}장 · <a href="#mo-${encodeURIComponent(h.id)}" data-outline="${esc(h.id)}">개요 펼치기</a>${on() ? ` · <a href="#mn" data-compose="branch" data-ref="${esc(h.id)}">여기에 쓰기</a>` : ""}</p></div>`;
      }).join("") || '<p class="muted">허브가 없어요.</p>'}</div>
      ${recent.length ? `<h3 class="mz-h">최근에 쓴 메모</h3><div class="mz-reflist">${recent.map(m => memoLink(m.id, m.edited || m.date)).join("")}</div>` : ""}`;
    setHash("#memos");
    renderSide();
  }
  // 이 메모가 속한 허브(가장 가까운 위쪽 구조 메모)
  function hubOf(m) {
    if (m.kind === "구조") return null;
    let p = parentOf(m.id);
    while (p) { const x = st.byId.get(p); if (x && x.kind === "구조") return x; p = parentOf(p); }
    return null;
  }
  const inOutline = (h, id) => String(h.outline || "").split(/\n/).some(l => linkId(l.trim().toLowerCase()) === id);
  function isDesc(id, anc) { return id !== anc && id.startsWith(anc) && segs(id).slice(0, segs(anc).length).join("") === anc && segs(id).length > segs(anc).length; }

  // ---------- 메모 한 장 ----------
  function openMemo(id, opts) {
    const m = st.byId.get(String(id || "").toLowerCase());
    if (!m) { renderHome(); return; }
    st.mode = "memo"; st.sel = m.id;
    const ordered = st.memos;
    const at = ordered.indexOf(m);
    const prev = ordered[at - 1], next = ordered[at + 1];
    const parent = parentOf(m.id);
    const kids = st.memos.filter(x => parentOf(x.id) === m.id);
    const back = [...new Set(st.back.get(m.id) || [])];
    const inline = inlineRefs(m.body).filter(x => st.byId.has(x) && !m.linkList.some(l => l.id === x));
    const entryKws = st.entryOf.get(m.id) || [];
    const resp = st.resp.filter(r => r.memo === m.id);
    const hubEmpty = m.kind === "구조" && !m.body;
    $("#mz-main").innerHTML = `
      ${opts && opts.banner ? `<p class="mz-banner">${esc(opts.banner)}</p>` : ""}
      ${st.flash ? `<p class="mz-banner ok">${esc(st.flash)}</p>` : ""}
      <article class="mz-card k-${esc(m.kind)}">
        <header class="mz-head"><span class="mz-no big">${esc(m.id)}</span><span class="mz-kind">${esc(KIND_LABEL[m.kind])}</span>
          <span class="mz-date">${esc(m.date)}${m.edited ? ` · 고침 ${esc(m.edited)}` : ""}${m.where ? ` · ${esc(m.where)}` : ""}</span></header>
        ${m.title ? `<h3 class="mz-title serif">${esc(m.title)}</h3>` : ""}
        ${m.body ? `<div class="mz-body serif">${bodyHTML(m.body)}</div>` : hubEmpty ? `<p class="mz-empty">이 허브가 답하려는 연구 질문을 한 문장으로 적어 보세요. 그 아래로 메모를 가지 쳐 쌓으면, 「개요 펼치기」에서 글의 뼈대가 돼요.</p>` : ""}
        ${m.sourceList.length ? `<section class="mz-sec"><h4>출처</h4><div class="mz-papers">${m.sourceList.map(paperChip).join("")}</div>${m.sourceNote ? `<p class="mz-quote">${esc(m.sourceNote)}</p>` : ""}</section>` : ""}
        ${m.kwList.length ? `<section class="mz-sec"><h4>색인어</h4><div class="kwcloud">${m.kwList.map(k => `<button type="button" class="kwbtn" data-mz-kw="${esc(k)}">${esc(k)}${entryKws.some(e => e.toLowerCase() === k.toLowerCase()) ? "<small>입구</small>" : ""}</button>`).join("")}</div></section>` : ""}
        ${m.linkList.length || inline.length ? `<section class="mz-sec"><h4>이어진 메모</h4><div class="mz-reflist">${m.linkList.map(l => memoLink(l.id, l.note)).join("")}${inline.map(x => memoLink(x, "본문에서")).join("")}</div></section>` : ""}
        ${back.length ? `<section class="mz-sec"><h4>이 메모를 가리키는 메모</h4><div class="mz-reflist">${back.map(x => memoLink(x)).join("")}</div></section>` : ""}
        ${m.relatedList.length ? `<section class="mz-sec"><h4>관련 논문</h4><div class="mz-papers">${m.relatedList.map(paperChip).join("")}</div></section>` : ""}
        <section class="mz-sec mz-seq"><h4>상자 안의 자리</h4>
          <div class="mz-seqrow">
            ${parent ? `<span>위 ${memoLink(parent)}</span>` : ""}
            ${prev ? `<span>앞 ${memoLink(prev.id)}</span>` : ""}
            ${next ? `<span>뒤 ${memoLink(next.id)}</span>` : ""}
          </div>
          ${kids.length ? `<p class="mz-kids">가지 ${kids.map(k => memoLink(k.id)).join("")}</p>` : ""}
        </section>
        <div class="mz-actions">
          ${m.kind === "구조" ? `<button type="button" class="btn primary" data-outline="${esc(m.id)}">개요 펼치기</button>` : ""}
          ${on() ? `<button type="button" class="btn${m.kind === "구조" ? "" : " primary"}" data-compose="branch" data-ref="${esc(m.id)}">${m.kind === "구조" ? "이 질문 아래에 쓰기" : "이 생각에 이어 쓰기"}</button>
          ${hubOf(m) && !inOutline(hubOf(m), m.id) ? `<button type="button" class="btn" data-add-outline="${esc(m.id)}" data-hub="${esc(hubOf(m).id)}" data-back="memo">허브 ${esc(hubOf(m).id)} 개요에 넣기</button>` : ""}
          <button type="button" class="btn" data-edit="${esc(m.id)}">${hubEmpty ? "연구 질문 쓰기" : "고치기"}</button>` : ""}
          <button type="button" class="btn" data-copy-memo="${esc(m.id)}">링크 복사</button>
        </div>
      </article>
      ${respHTML(m, resp)}`;
    st.flash = "";
    setHash("#m-" + encodeURIComponent(m.id));
    renderSide();
    if (!(opts && opts.keepScroll)) toMain();
  }

  // 체텔의 응답: 메모 옆에 따로. 연결 제안은 수락해야 링크가 돼요.
  function respHTML(m, resp) {
    const head = `<section class="mz-chetel"><h4>체텔의 응답 <small>체텔은 메모를 고치지 않고, 잇기만 제안해요</small></h4>`;
    if (!resp.length) {
      const wait = m.body && (m.edited || m.date) ? "내일 아침 체텔이 이어질 메모와 논문, 긴장, 질문 하나를 여기에 달아요." : "";
      return wait ? `${head}<p class="muted">${wait}</p></section>` : "";
    }
    const tag = (k) => /먼/.test(k) ? "먼 연결" : /연결/.test(k) ? "연결" : /긴장|모순/.test(k) ? "긴장" : /질문/.test(k) ? "질문" : k;
    return head + resp.map(r => {
      const t = tag(r.kind);
      const target = r.target ? (/^10\./.test(normDoi(r.target)) ? paperChip(normDoi(r.target)) : st.byId.has(linkId(r.target)) ? memoLink(linkId(r.target)) : esc(r.target)) : "";
      const isLink = /연결/.test(r.kind);
      const acts = pending(r) && on() ? `<div class="mz-ract">
          ${isLink ? `<button type="button" class="btn primary" data-decide="accept" data-sid="${esc(r.sid)}">수락해서 잇기</button>` : ""}
          ${!isLink ? `<button type="button" class="btn" data-compose="branch" data-ref="${esc(m.id)}" data-answers="${esc(r.sid)}">메모로 ${t === "질문" ? "답하기" : "짚기"}</button>` : ""}
          <button type="button" class="btn" data-decide="reject" data-sid="${esc(r.sid)}">넘기기</button></div>` : "";
      const cls = { "연결": "link", "먼 연결": "far", "긴장": "tension", "질문": "question" }[t] || "other";
      return `<div class="mz-resp t-${cls}${pending(r) ? "" : " done"}" id="r-${esc(r.sid)}">
        <p class="mz-rhead"><span class="mz-rtag">${esc(t)}</span><span class="mz-date">${esc(r.date)}</span>${pending(r) ? "" : `<span class="mz-rstate">${esc(r.state)}${r.done ? " · " + esc(r.done) : ""}</span>`}</p>
        ${target ? `<div class="mz-rtarget">${target}</div>` : ""}
        <p>${esc(r.text)}</p>${r.basis ? `<p class="mz-basis">근거: ${esc(r.basis)}</p>` : ""}${acts}
        <p class="lt-form-msg" role="status"></p></div>`;
    }).join("") + `</section>`;
  }

  // ---------- 쓰기·고치기 ----------
  // 처음 보이는 칸은 셋뿐이에요: 어디에 이어 쓸지, 한 줄 요지, 메모. 나머지(출처, 링크, 색인, 종류, 놓는 방식)는 접어 둬요.
  function openUnlock() {
    st.mode = "unlock";
    $("#mz-main").innerHTML = `
      <form class="mz-form mz-unlock" id="mz-unlock" novalidate>
        <h3 class="mz-h">메모를 쓰려면 잠금을 풀어 주세요</h3>
        <p class="muted">읽기는 누구나 할 수 있고, 쓰기는 서신 비밀 문구를 아는 분만 해요. 이 기기에서 한 번 풀면 다음부터는 묻지 않아요.</p>
        <div class="lt-form-act" style="margin:12px 0 0">
          <input type="password" class="lt-secret" id="mz-secret" placeholder="서신 비밀 문구" autocomplete="current-password" aria-label="서신 비밀 문구">
          <button type="submit" class="btn primary">풀고 쓰기</button>
        </div>
        <p class="lt-form-msg" id="mz-umsg" role="status"></p>
      </form>`;
    renderSide();
    toMain();
    $("#mz-secret").focus();
  }
  function openCompose(d) {
    if (!on()) { openUnlock(); return; }
    st.mode = "compose";
    const edit = d.id ? st.byId.get(d.id) : null;
    const m = edit || {};
    st.draft = { id: edit ? edit.id : "", mode: d.mode === "after" ? "after" : "branch", ref: d.ref || "", answers: d.answers || "", kind: d.kind || m.kind || "", kindTouched: !!edit || !!d.kind };
    const ans = d.answers ? st.resp.find(r => r.sid === d.answers) : null;
    const isEntry = edit ? (st.entryOf.get(edit.id) || []).length > 0 : false;
    const hubs = st.memos.filter(x => x.kind === "구조"), rest = st.memos.filter(x => x.kind !== "구조");
    const opt = (x) => `<option value="${esc(x.id)}"${x.id === st.draft.ref ? " selected" : ""}>${esc(x.id)} · ${esc(memoLabel(x) || "(빈 허브)")}</option>`;
    const kwOpts = [...new Set([...(SB.keywords ? [...SB.keywords.values()].filter(e => e.kind === "개념").map(e => e.label) : []), ...st.index.map(x => x.kw), ...st.memos.flatMap(x => x.kwList)])].sort((a, b) => a.localeCompare(b));
    const paperOpts = (SB.state.papers || []).filter(p => p.doi).map(p => `<option value="${esc(p.doi)}">${esc(shortCite(p))} ${esc(p.title.slice(0, 80))}</option>`).join("");
    const srcVal = (m.sourceList || []).join("; ") || d.sources || "";
    const moreOpen = edit && (m.links || m.keywords || m.kind === "구조");
    $("#mz-main").innerHTML = `
      <form class="mz-form" id="mz-form" novalidate>
        <h3 class="mz-h">${edit ? `${esc(edit.id)}번 메모 고치기` : "새 메모"}</h3>
        ${ans ? `<p class="mz-banner">체텔의 ${esc(/질문/.test(ans.kind) ? "질문" : "짚은 점")}에 메모로 답해요: “${esc(ans.text)}”</p>` : ""}
        ${edit ? `<p class="muted">번호 ${esc(edit.id)}는 바뀌지 않아요.</p>` : `
        <label class="mz-f">어디에 이어 쓸까요? <small>허브나 메모를 고르면 그 아래로 가지를 쳐요</small>
          <select id="mz-ref">
            <option value=""${st.draft.ref ? "" : " selected"}>새 줄기로 시작 (어디에도 잇지 않음)</option>
            ${hubs.length ? `<optgroup label="연구 허브">${hubs.map(opt).join("")}</optgroup>` : ""}
            ${rest.length ? `<optgroup label="내 메모">${rest.map(opt).join("")}</optgroup>` : ""}
          </select></label>
        <p class="mz-preview" id="mz-preview" aria-live="polite"></p>`}
        <label class="mz-f">한 줄 요지<input id="mz-title" maxlength="200" value="${esc(m.title || "")}" placeholder="내 말로, 주장 하나"></label>
        <label class="mz-f">메모 <small id="mz-guide"></small><textarea id="mz-body" rows="8" maxlength="6000" placeholder="요약 말고, 이 생각이 지금 내 생각과 어디서 부딪히는지 내 말로 적어요.">${esc(m.body || "")}</textarea></label>
        <p class="mz-hint" id="mz-len"></p>
        <label class="mz-f">함께 떠오르는 메모 <small>부딪히거나 이어지는 메모 번호를 ; 로. 본문에 →3b 라고 써도 돼요</small><input id="mz-links" list="mz-ids-dl" value="${esc(m.links || "")}" placeholder="예: 2a; 3b(반대 사례)"></label>
        <datalist id="mz-ids-dl">${st.memos.map(x => `<option value="${esc(x.id)}">${esc(memoLabel(x))}</option>`).join("")}</datalist>
        <button type="button" class="linkish mz-addsrc" id="mz-addsrc"${srcVal ? " hidden" : ""}>+ 출처 논문 붙이기</button>
        <div class="mz-lit" id="mz-lit"${srcVal ? "" : " hidden"}>
          <label class="mz-f">출처 논문 <small>논문 제목이나 DOI를 치면 목록에서 고를 수 있어요</small><input id="mz-sources" list="mz-papers-dl" value="${esc(srcVal)}" placeholder="10.xxxx/…"></label>
          <datalist id="mz-papers-dl">${paperOpts}</datalist>
          <div class="mz-papers" id="mz-src-show"></div>
          <label class="mz-f">출처 대목 <small>쪽수나 짧은 인용</small><input id="mz-srcnote" maxlength="1000" value="${esc(m.sourceNote || "")}"></label>
        </div>
        <details class="mz-more"${moreOpen ? " open" : ""}>
          <summary>놓는 방식 · 색인 · 종류 <small>안 써도 돼요</small></summary>
          ${edit ? "" : `<div class="mz-f">놓는 방식
            <div class="seg" role="group" aria-label="놓는 방식">
              <button type="button" data-pmode="branch" aria-pressed="true">이 메모에서 가지 치기</button>
              <button type="button" data-pmode="after" aria-pressed="false">바로 뒤에 나란히 잇기</button>
            </div></div>`}
          <label class="mz-f">색인어 <small>개념 이름을 쓰면 연결망과 이어져요. ; 로</small><input id="mz-kws" list="mz-kw-dl" value="${esc(m.keywords || "")}"></label>
          <datalist id="mz-kw-dl">${kwOpts.map(k => `<option value="${esc(k)}">`).join("")}</datalist>
          <label class="mz-check"><input type="checkbox" id="mz-entry"${isEntry ? " checked" : ""}> 이 색인어로 들어올 때 먼저 읽을 메모(입구)로 두기</label>
          <fieldset class="mz-kinds"><legend>종류</legend>
            ${["생각", "문헌", "구조"].map(k => `<label><input type="radio" name="mz-kind" value="${k}"> ${KIND_LABEL[k]}</label>`).join("")}
          </fieldset>
          <label class="mz-f mz-outline" id="mz-outline-wrap">구조 순서 <small>한 줄에 메모 번호 하나, # 으로 시작하면 절 제목</small><textarea id="mz-outline" rows="6" placeholder="# 1. 문제 제기&#10;1a&#10;1a1&#10;# 2. 이론적 배경&#10;2b">${esc(m.outline || "")}</textarea></label>
        </details>
        <div class="lt-form-row"><div class="lt-form-act">
          <button type="button" class="btn" data-cancel>그만 쓰기</button>
          <button type="submit" class="btn primary">${edit ? "고친 내용 저장" : "상자에 꽂기"}</button></div></div>
        <p class="lt-form-msg" id="mz-msg" role="status"></p>
      </form>`;
    refreshForm();
    setHash(edit ? "#m-" + encodeURIComponent(edit.id) : "#mn");
    renderSide();
    toMain();
    $(edit ? "#mz-body" : "#mz-title").focus();
  }
  const GUIDES = {
    "생각": "한 장에 생각 하나",
    "문헌": "저자의 말은 출처 대목에, 여기엔 내 생각과 맞고 어긋나는 곳을",
    "구조": "이 허브가 답하려는 질문을 한 문장으로"
  };
  function currentKind() {
    if (st.draft.kindTouched) return st.draft.kind || "생각";
    return list(($("#mz-sources") || {}).value).length ? "문헌" : "생각";
  }
  function refreshForm() {
    const f = $("#mz-form"); if (!f) return;
    const kind = currentKind();
    f.querySelectorAll('input[name="mz-kind"]').forEach(r => { r.checked = r.value === kind; });
    $("#mz-guide").textContent = GUIDES[kind];
    $("#mz-outline-wrap").hidden = kind !== "구조";
    const pv = $("#mz-preview");
    if (pv) {
      const ref = ($("#mz-ref") || {}).value || "";
      f.querySelectorAll("[data-pmode]").forEach(b => { b.setAttribute("aria-pressed", b.dataset.pmode === st.draft.mode); b.disabled = !ref; });
      const p = ref ? place(st.draft.mode, ref) : place("root", "");
      pv.innerHTML = p ? `이 메모는 <b class="mz-no">${esc(p.id)}</b>번이 돼요 · ${esc(p.where)}` : "";
    }
    const len = $("#mz-body").value.length;
    $("#mz-len").textContent = len > 1500 ? `${len}자예요. 생각이 둘 이상이면 두 장으로 나눠 쓰는 게 루만식이에요.` : "";
    $("#mz-src-show").innerHTML = list($("#mz-sources").value).map(normDoi).filter(d => /^10\./.test(d)).map(paperChip).join("");
  }
  async function submitForm() {
    const f = $("#mz-form"), msg = $("#mz-msg"), btn = f.querySelector('button[type="submit"]');
    const kind = currentKind();
    const title = $("#mz-title").value.trim(), body = $("#mz-body").value.trim();
    if (!title && !body) { msg.className = "lt-form-msg err"; msg.textContent = "한 줄 요지나 메모를 적어 주세요."; return; }
    // 본문의 →3b 표기도 이어진 메모 칸에 더해 둬요.
    const links = list($("#mz-links").value);
    inlineRefs(body).forEach(id => { if (st.byId.has(id) && !links.some(l => linkId(l) === id)) links.push(id); });
    const payload = {
      action: "memo_save", kind, title, body,
      sources: $("#mz-sources").value, sourceNote: $("#mz-srcnote").value,
      links: links.join("; "), keywords: $("#mz-kws").value, entry: $("#mz-entry").checked,
      outline: kind === "구조" ? $("#mz-outline").value : ""
    };
    if (st.draft.id) payload.id = st.draft.id;
    else { const ref = ($("#mz-ref") || {}).value || ""; payload.place = ref ? { mode: st.draft.mode, ref } : { mode: "root", ref: "" }; }
    if (st.draft.answers) payload.answers = st.draft.answers;
    btn.disabled = true; msg.className = "lt-form-msg"; msg.textContent = "상자에 꽂는 중…";
    const r = await send(payload);
    btn.disabled = false;
    if (!r.ok) { msg.className = "lt-form-msg err"; msg.textContent = r.msg; return; }
    applySaved(r.data, payload);
    st.flash = (r.data.created ? `${r.data.id}번으로 꽂았어요. 내일 아침 체텔이 이어질 곳을 옆에 달아 둬요.` : "고친 내용을 저장했어요.") + (r.data.dropped && r.data.dropped.length ? ` 상자에 없는 번호(${r.data.dropped.join(", ")})는 잇지 않았어요.` : "");
    openMemo(r.data.id);
  }
  function applySaved(data, payload) {
    const m = fromSheet(data.memo || {});
    if (!m.id) return;
    const i = st.memos.findIndex(x => x.id === m.id);
    if (i >= 0) st.memos[i] = m; else st.memos.push(m);
    if (!payload.keepIndex) st.index.forEach(x => { x.idList = x.idList.filter(id => id !== m.id); });
    if (payload.entry && !payload.keepIndex) m.kwList.forEach(k => {
      let x = st.index.find(y => y.kw.toLowerCase() === k.toLowerCase());
      if (!x) { x = { kw: k, ids: "", group: "", date: "", idList: [] }; st.index.push(x); }
      x.idList.push(m.id);
    });
    if (payload.answers) { const rr = st.resp.find(x => x.sid === payload.answers); if (rr) { rr.state = `답함(${m.id})`; rr.done = data.memo["고친 날짜"] || data.memo["쓴 날짜"] || ""; } }
    reindex();
  }

  const ERR = {
    secret: "비밀 문구가 맞지 않아요. 이 기기에 저장된 문구를 지웠으니 맨 아래에서 잠금을 다시 풀어 주세요.",
    locked: "비밀 문구가 여러 번 틀려서 한 시간 동안 잠겨 있어요.",
    no_secret: "답장 창구에 비밀 문구가 아직 설정되지 않았어요.",
    no: "답장 창구 스크립트를 새 버전으로 배포해야 메모를 쓸 수 있어요.",
    empty: "한 줄 요지나 메모를 적어 주세요.",
    too_long: "너무 길어요. 메모는 6,000자까지예요. 생각이 둘이면 나눠 써 보세요.",
    place: "꽂을 자리를 찾지 못했어요. 이어 받을 메모를 다시 골라 주세요.",
    not_found: "시트에서 그 메모나 응답을 찾지 못했어요. 새로 고친 뒤 다시 해 주세요.",
    done: "이미 처리한 제안이에요.",
    kind: "연결 제안만 수락할 수 있어요.",
    key: "요청이 올바르지 않아요.",
    server: "저장하지 못했어요. 잠시 뒤에 다시 해 주세요."
  };
  async function send(payload) {
    const secret = SB.secret ? SB.secret() : "";
    if (!secret) return { ok: false, msg: ERR.secret };
    const r = await SB.post(Object.assign({ secret }, payload));
    if (r && r.ok) return { ok: true, data: r };
    const err = (r && r.error) || "server";
    if (err === "secret" || err === "locked") SB.adminReset && SB.adminReset();
    return { ok: false, msg: ERR[err] || ERR.server };
  }

  // ---------- 허브의 개요 펼치기 ----------
  function outlineItems(h) {
    const lines = String(h.outline || "").split(/\n/).map(x => x.trim()).filter(Boolean);
    if (lines.length) return { items: lines.map(l => /^#/.test(l) ? { head: l.replace(/^#+\s*/, "") } : { id: linkId(l.toLowerCase()), note: l.replace(/^\s*[0-9][0-9a-z]*\s*/, "") }).filter(x => x.head || x.id), fromOrder: true };
    return { items: st.memos.filter(m => isDesc(m.id, h.id)).map(m => ({ id: m.id, depth: depth(m.id) - depth(h.id) })), fromOrder: false };
  }
  function openOutline(id) {
    const h = st.byId.get(String(id || "").toLowerCase());
    if (!h) { renderHome(); return; }
    st.mode = "outline"; st.sel = h.id;
    const { items, fromOrder } = outlineItems(h);
    const inside = new Set(items.filter(x => x.id).map(x => x.id));
    const near = [...new Set([...st.memos.filter(m => isDesc(m.id, h.id)).map(m => m.id), ...h.linkList.map(l => l.id), ...(st.back.get(h.id) || [])])].filter(x => !inside.has(x) && x !== h.id && st.byId.has(x));
    const block = (it) => {
      if (it.head) return `<h4 class="mz-ohead">${esc(it.head)}</h4>`;
      const m = st.byId.get(it.id);
      if (!m) return `<p class="mz-omiss">${esc(it.id)}: 상자에 없는 번호예요.</p>`;
      return `<div class="mz-oitem" style="--d:${Math.min(it.depth || 0, 4)}">${memoLink(m.id)}${m.body ? `<div class="mz-obody serif">${bodyHTML(m.body)}</div>` : ""}${m.sourceList.length ? `<p class="mz-ocite">${m.sourceList.map(d => { const p = paperOf(d); return p ? esc(shortCite(p)) : "doi:" + esc(d); }).join("; ")}</p>` : ""}</div>`;
    };
    $("#mz-main").innerHTML = `
      <div class="mz-outlinehead"><p class="mz-kind">허브 ${esc(h.id)} · 개요</p><h3 class="mz-title serif">${esc(h.title || "(이름 없는 허브)")}</h3>
        ${h.body ? `<p class="mz-q serif">${bodyHTML(h.body)}</p>` : `<p class="mz-empty">허브 질문이 아직 비어 있어요. 질문이 있어야 개요가 글이 돼요.</p>`}
        <p class="muted">${fromOrder ? "구조 순서에 적은 차례대로 펼쳤어요." : "구조 순서가 비어 있어, 이 허브에서 가지 친 메모를 상자 순서대로 펼쳤어요. 글의 차례가 잡히면 허브를 고쳐 구조 순서에 번호를 놓아 보세요."}</p>
        <div class="mz-actions"><button type="button" class="btn primary" data-export="${esc(h.id)}">글 뼈대로 복사</button>
          <button type="button" class="btn" data-memo="${esc(h.id)}">허브 메모 보기</button>
          ${on() ? `<button type="button" class="btn" data-edit="${esc(h.id)}">구조 순서 고치기</button>` : ""}</div>
        <p class="lt-form-msg" id="mz-omsg" role="status"></p></div>
      <div class="mz-outline-body">${items.length ? items.map(block).join("") : `<p class="muted">아직 이 허브에서 가지 친 메모가 없어요.${on() ? " 허브 메모에서 「여기서 가지 치기」로 첫 메모를 꽂아 보세요." : ""}</p>`}</div>
      ${near.length ? `<section class="mz-sec"><h4>개요에 아직 없는 가까운 메모</h4><div class="mz-near">${near.map(x => `<div>${memoLink(x)}${on() ? `<button type="button" class="btn mini" data-add-outline="${esc(x)}" data-hub="${esc(h.id)}">개요에 넣기</button>` : ""}</div>`).join("")}</div></section>` : ""}
      ${(() => { const refs = refsFor(items); return refs.length ? `<section class="mz-sec"><h4>참고문헌</h4><ol class="mz-refs">${refs.map(r => `<li>${esc(r)}</li>`).join("")}</ol></section>` : ""; })()}`;
    setHash("#mo-" + encodeURIComponent(h.id));
    renderSide();
    toMain();
  }
  function apa(p) { return `${p.authors || ""}${p.year ? ` (${p.year}).` : "."} ${p.title}.${p.journal ? " " + p.journal + "." : ""}${p.doi ? " https://doi.org/" + p.doi : ""}`.trim(); }
  function refsFor(items) {
    const dois = [...new Set(items.filter(x => x.id && st.byId.has(x.id)).flatMap(x => { const m = st.byId.get(x.id); return [...m.sourceList, ...m.relatedList]; }))];
    return dois.map(d => { const p = paperOf(d); return p ? apa(p) : "https://doi.org/" + d; }).sort((a, b) => a.localeCompare(b));
  }
  function exportText(h) {
    const { items } = outlineItems(h);
    const out = [`${h.title || "허브 " + h.id}`, h.body ? "\n" + h.body : "", ""];
    items.forEach(it => {
      if (it.head) { out.push("", "## " + it.head, ""); return; }
      const m = st.byId.get(it.id); if (!m) return;
      const cite = m.sourceList.map(d => { const p = paperOf(d); return p ? shortCite(p) : "doi:" + d; }).join("; ");
      out.push(`[${m.id}] ${m.title || ""}`.trim());
      if (m.body) out.push(m.body.replace(/(→|->)\s*([0-9][0-9a-z]*)/g, "[$2]"));
      if (cite) out.push(`(${cite})`);
      out.push("");
    });
    const refs = refsFor(items);
    if (refs.length) out.push("", "참고문헌", ...refs);
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }
  // 허브의 구조 순서에 번호 하나를 더해요. 다른 칸은 그대로 보내요(memo_save는 모든 칸을 다시 적어요).
  function payloadOf(m) {
    return { action: "memo_save", id: m.id, kind: m.kind, title: m.title, body: m.body, sources: m.sourceList.join("; "), sourceNote: m.sourceNote,
      links: m.links, keywords: m.keywords, entry: (st.entryOf.get(m.id) || []).length > 0, outline: m.outline };
  }

  // ---------- 색인 ----------
  function openIndex() {
    st.mode = "index"; st.sel = "";
    const used = new Map();
    st.memos.forEach(m => m.kwList.forEach(k => { const key = k.toLowerCase(); if (!used.has(key)) used.set(key, { kw: k, ids: [] }); used.get(key).ids.push(m.id); }));
    const rows = st.index.filter(x => x.idList.length).map(x => ({ kw: x.kw, entries: x.idList, group: x.group, others: ((used.get(x.kw.toLowerCase()) || {}).ids || []).filter(id => !x.idList.includes(id)) }));
    const noEntry = [...used.values()].filter(u => !st.index.some(x => x.idList.length && x.kw.toLowerCase() === u.kw.toLowerCase()));
    const concept = (label) => {
      if (!SB.resolveConcept || !SB.keywords) return "";
      const c = SB.resolveConcept(label), e = SB.keywords.get(c.gkey);
      return e ? `<button type="button" class="kwbtn" data-graph-kw="${esc(c.gkey)}" title="연결망에서 이 개념 묶음 보기">${esc(e.label)}<small>논문 ${e.papers.length}</small></button>` : "";
    };
    rows.sort((a, b) => a.kw.localeCompare(b.kw));
    $("#mz-main").innerHTML = `
      <h3 class="mz-h">색인 <small>루만의 키워드 색인처럼, 낱말마다 들어가는 입구 몇 장만 가리켜요</small></h3>
      ${rows.length ? `<dl class="mz-index">${rows.map(r => `<div id="mi-${esc(r.kw)}"><dt>${esc(r.kw)} ${concept(r.group || r.kw)}</dt>
        <dd>${r.entries.map(id => memoLink(id)).join("")}${r.others.length ? `<p class="muted mz-others">같은 색인어를 단 메모 ${r.others.map(id => `<a href="#m-${encodeURIComponent(id)}" data-memo="${esc(id)}" class="mz-no">${esc(id)}</a>`).join(" ")}</p>` : ""}</dd></div>`).join("")}</dl>`
        : `<p class="muted">아직 입구로 둔 메모가 없어요. 메모를 쓸 때 색인어를 달고 「입구로 두기」를 고르면 여기에 올라와요.</p>`}
      ${noEntry.length ? `<section class="mz-sec"><h4>입구가 없는 색인어</h4><p class="muted">메모에 달렸지만 아직 입구로 정한 메모가 없어요. 이 낱말로 들어올 때 가장 먼저 읽을 메모를 하나 골라 입구로 두면 좋아요.</p>
        <div class="kwcloud">${noEntry.map(u => `<span class="kwbtn static">${esc(u.kw)}<small>${u.ids.map(esc).join(" ")}</small></span>`).join("")}</div></section>` : ""}`;
    setHash("#mi");
    renderSide();
    toMain();
  }

  // ---------- 체텔의 응답 모아 보기 ----------
  function openInbox() {
    st.mode = "inbox"; st.sel = "";
    const wait = st.resp.filter(pending);
    const byMemo = new Map();
    wait.forEach(r => { if (!byMemo.has(r.memo)) byMemo.set(r.memo, []); byMemo.get(r.memo).push(r); });
    $("#mz-main").innerHTML = `<h3 class="mz-h">체텔의 응답 <small>아직 수락하거나 넘기지 않은 것</small></h3>
      ${wait.length ? [...byMemo.entries()].sort((a, b) => fzCmp(a[0], b[0])).map(([id, rs]) => { const m = st.byId.get(id); return m ? `<div class="mz-inbox-item">${memoLink(id)}${respHTML(m, rs)}</div>` : ""; }).join("")
        : `<p class="muted">기다리는 응답이 없어요. 새 메모를 쓰면 다음 날 아침 체텔이 응답을 달아요.</p>`}`;
    setHash("#memos");
    renderSide();
    toMain();
  }

  // 상자 뒤적이기: 한동안 안 본 메모를 하나 꺼내 지금의 생각과 견주게 해요.
  function shuffle() {
    const pool = st.memos.filter(m => m.kind !== "구조" && m.body);
    if (!pool.length) { renderHome(); return; }
    const old = pool.filter(m => (Date.now() - Date.parse(m.edited || m.date || "")) > 7 * 864e5);
    const src = old.length ? old : pool;
    const m = src[Math.floor(Math.random() * src.length)];
    openMemo(m.id, { banner: "상자에서 꺼낸 메모예요. 지금의 생각과 견줘 보고, 달라졌으면 이 메모에서 가지를 쳐 보세요." });
  }

  // ---------- 논문 상세와 잇기 ----------
  SB.memoPaperHTML = (p) => {
    if (!st.loaded || !p || !p.doi) return "";
    const d = normDoi(p.doi);
    const mine = st.memos.filter(m => m.sourceList.includes(d) || m.relatedList.includes(d));
    if (!mine.length && !on()) return "";
    return `<section class="sec mz-insec"><h3>병준의 메모</h3>
      ${mine.length ? `<div class="mz-reflist">${mine.map(m => memoLink(m.id, m.sourceList.includes(d) ? "출처" : "관련")).join("")}</div>` : `<p class="muted">이 논문으로 쓴 메모가 아직 없어요.</p>`}
      ${on() ? `<p style="margin-top:8px"><button type="button" class="btn" data-memo-from-doi="${esc(d)}">이 논문으로 문헌 메모 쓰기</button></p>` : ""}</section>`;
  };

  // ---------- 이벤트 ----------
  function goMemos() { if (SB.setView) SB.setView("memos"); }
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-memo]");
    if (a && (view.contains(a) || a.closest("#detail"))) {
      e.preventDefault();
      const dlg = $("#detail"); if (dlg && dlg.open && a.closest("#detail")) dlg.close();
      goMemos(); openMemo(a.dataset.memo); return;
    }
    const nd = e.target.closest("[data-memo-from-doi]");
    if (nd) {
      e.preventDefault();
      const dlg = $("#detail"); if (dlg && dlg.open) dlg.close();
      goMemos();
      const hub = st.memos.find(m => m.kind === "구조");
      openCompose({ mode: "branch", ref: hub ? hub.id : "", kind: "문헌", sources: nd.dataset.memoFromDoi });
    }
  });
  view.addEventListener("click", async (e) => {
    const t = e.target;
    const op = t.closest("[data-open]");
    if (op) { e.preventDefault(); const p = SB.state.papers.find(x => x._i === +op.dataset.open); if (p) SB.openDetail(p); return; }
    if (t.closest("#mz-home")) { renderHome(); return; }
    if (t.closest("#mz-new") || t.closest("#mz-first-write")) { openCompose({ mode: "branch", ref: st.mode === "memo" ? st.sel : "" }); return; }
    if (t.closest("#mz-addsrc")) { $("#mz-lit").hidden = false; t.closest("#mz-addsrc").hidden = true; $("#mz-sources").focus(); return; }
    if (t.closest("#mz-shuffle")) { shuffle(); return; }
    if (t.closest("#mz-index-btn")) { openIndex(); return; }
    if (t.closest("#mz-inbox")) { openInbox(); return; }
    const ol = t.closest("[data-outline]"); if (ol) { e.preventDefault(); openOutline(ol.dataset.outline); return; }
    const cp = t.closest("[data-compose]"); if (cp) { e.preventDefault(); openCompose({ mode: cp.dataset.compose, ref: cp.dataset.ref, answers: cp.dataset.answers || "" }); return; }
    const ed = t.closest("[data-edit]"); if (ed) { openCompose({ id: ed.dataset.edit }); return; }
    if (t.closest("[data-cancel]")) { st.draft && st.draft.id ? openMemo(st.draft.id) : st.sel ? openMemo(st.sel) : renderHome(); return; }
    const pm = t.closest("[data-pmode]"); if (pm) { st.draft.mode = pm.dataset.pmode; refreshForm(); return; }
    const kw = t.closest("[data-mz-kw]"); if (kw) { openIndex(); const el = document.getElementById("mi-" + kw.dataset.mzKw); if (el) el.scrollIntoView({ block: "center" }); return; }
    const gk = t.closest("[data-graph-kw]"); if (gk) { SB.setView("graph"); SB.focusNode && SB.focusNode("k:" + gk.dataset.graphKw); return; }
    const cm = t.closest("[data-copy-memo]");
    if (cm) { try { await navigator.clipboard.writeText(location.href.split("#")[0] + "#m-" + encodeURIComponent(cm.dataset.copyMemo)); cm.textContent = "복사했어요"; } catch (_) {} return; }
    const ex = t.closest("[data-export]");
    if (ex) {
      const h = st.byId.get(ex.dataset.export), msg = $("#mz-omsg");
      try { await navigator.clipboard.writeText(exportText(h)); msg.className = "lt-form-msg ok"; msg.textContent = "글 뼈대를 복사했어요. 문서에 붙여 넣고 [번호]를 문장으로 풀어 쓰면 돼요."; }
      catch (_) { msg.className = "lt-form-msg err"; msg.textContent = "복사하지 못했어요. 브라우저가 클립보드를 막았어요."; }
      return;
    }
    const ao = t.closest("[data-add-outline]");
    if (ao) {
      const h = st.byId.get(ao.dataset.hub); if (!h) return;
      ao.disabled = true;
      const p = payloadOf(h); p.outline = (String(h.outline || "").trim() + "\n" + ao.dataset.addOutline).trim();
      const r = await send(p);
      if (!r.ok) { ao.disabled = false; const msg = $("#mz-omsg"); if (msg) { msg.className = "lt-form-msg err"; msg.textContent = r.msg; } else { ao.textContent = r.msg; } return; }
      applySaved(r.data, p);
      if (ao.dataset.back === "memo") { st.flash = `허브 ${h.id} 개요 끝에 넣었어요. 「개요 펼치기」에서 자리를 옮길 수 있어요.`; openMemo(ao.dataset.addOutline, { keepScroll: true }); }
      else openOutline(h.id);
      return;
    }
    const dc = t.closest("[data-decide]");
    if (dc) {
      const box = dc.closest(".mz-resp"), msg = box.querySelector(".lt-form-msg");
      box.querySelectorAll("button").forEach(b => b.disabled = true);
      msg.className = "lt-form-msg"; msg.textContent = dc.dataset.decide === "accept" ? "잇는 중…" : "넘기는 중…";
      const r = await send({ action: "memo_decide", sid: dc.dataset.sid, decision: dc.dataset.decide });
      if (!r.ok) { box.querySelectorAll("button").forEach(b => b.disabled = false); msg.className = "lt-form-msg err"; msg.textContent = r.msg; return; }
      const rr = st.resp.find(x => x.sid === dc.dataset.sid);
      if (rr) { rr.state = r.data.state; rr.done = new Date().toISOString().slice(0, 10); }
      if (r.data.memo) applySaved({ memo: r.data.memo }, { keepIndex: true });
      const keep = st.mode;
      if (keep === "inbox") openInbox(); else openMemo(rr ? rr.memo : st.sel, { keepScroll: true });
    }
  });
  view.addEventListener("input", (e) => {
    if (e.target.id === "mz-q") { st.q = e.target.value; renderSide(); return; }
    if (e.target.closest("#mz-form")) refreshForm();
  });
  view.addEventListener("change", (e) => {
    if (e.target.name === "mz-kind") { st.draft.kind = e.target.value; st.draft.kindTouched = true; }
    if (e.target.closest("#mz-form")) refreshForm();
  });
  view.addEventListener("submit", async (e) => {
    if (e.target.id === "mz-form") { e.preventDefault(); submitForm(); return; }
    if (e.target.id === "mz-unlock") {
      e.preventDefault();
      const i = $("#mz-secret"), msg = $("#mz-umsg"), secret = i.value.trim();
      if (!secret) { i.focus(); return; }
      msg.className = "lt-form-msg"; msg.textContent = "확인하는 중…";
      const r = await SB.unlock(secret);
      if (r.ok) { history.replaceState(null, "", location.pathname + location.search + "#mn"); location.reload(); return; }
      msg.className = "lt-form-msg err"; msg.textContent = r.msg;
    }
  });

  function applyHash() {
    const h = location.hash;
    let m;
    if ((m = h.match(/^#m-(.+)$/))) openMemo(decodeURIComponent(m[1]));
    else if ((m = h.match(/^#mo-(.+)$/))) openOutline(decodeURIComponent(m[1]));
    else if (h === "#mi") openIndex();
    else if (h === "#mn") openCompose({});
    else if (st.mode === "home" || !st.sel) renderHome();
  }
  SB.memosHome = () => { if (st.loaded && st.mode !== "home") renderHome(); };
  SB.onMemosShow = () => { if (st.loaded) applyHash(); };
  window.addEventListener("hashchange", () => { if (/^#(memos|m-.+|mo-.+|mi|mn)$/.test(location.hash)) { goMemos(); applyHash(); } });

  function start() {
    load().then(() => {
      st.loaded = true;
      $("#mz-status").hidden = true;
      if (!$("#view-memos").hidden) applyHash(); else renderSide();
      if (SB.refreshDetailTerms) SB.refreshDetailTerms();
    }).catch(() => {
      st.err = CFG.SETUP_NEEDED ? CFG.SETUP_MESSAGE : "메모상자를 불러오지 못했어요. 시트에 「메모상자」 탭이 있는지, config.js의 MEMOS_GID가 맞는지 확인해 주세요.";
      $("#mz-status").textContent = st.err;
    });
  }
  // 논문(출처 칩)과 개념 묶음이 준비된 뒤에 그려요.
  if (SB.ready) start(); else SB.listeners.push(() => start());
})();
