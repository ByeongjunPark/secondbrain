(() => {
  "use strict";
  const CFG = window.SECOND_BRAIN_CONFIG || {};
  const AXES = CFG.AXES || ["피드백 리터러시", "페이딩 설계", "학습자 주체성·SRL"];

  // 시트 머리글 → 내부 필드. 열 순서가 바뀌어도 머리글 이름으로 찾아요.
  const FIELDS = {
    "날짜": "date", "제목": "title", "저자": "authors", "저널": "journal",
    "연도": "year", "DOI": "doi", "축": "axes", "연구 목적": "aim",
    "이론적 배경": "theory", "설계·방법": "method", "결과": "results",
    "시사점": "implications", "스키마 확장 방안": "schema", "확인 범위": "scope",
    "키워드": "keywords", "구분": "era", "인용 사슬": "citedFrom", "이론 갈래": "branches",
    "도식": "figure", "도식 설명": "figureNote", "결과 표": "resultsTable", "읽은 범위": "readScope",
    "원문 구하기": "access", "원문 위치": "accessNote"
  };
  const SECTIONS = [
    ["aim", "연구 목적"], ["theory", "이론적 배경"], ["method", "설계·방법"],
    ["results", "결과"], ["implications", "시사점"], ["schema", "내 연구 스키마 확장 방안", "highlight"],
    ["scope", "확인 범위", "verify"]
  ];

  const $ = (s) => document.querySelector(s);
  const state = { papers: [], q: "", axes: new Set(), branches: new Set(), axis: "", journal: "", year: "", era: "", kw: "", read: "", access: "", sort: "date-desc" };
  const SB = window.SB = { state, AXES, listeners: [], keywords: new Map() };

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

  const normKey = (s) => s.toLowerCase().replace(/[‐-―]/g, "-").replace(/\s+/g, " ").trim();
  function normDoi(d) {
    return String(d || "").replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").trim();
  }
  function splitList(s, re) { return String(s || "").split(re).map(x => x.trim()).filter(Boolean); }

  function rowsToRecords(rows) {
    if (!rows.length) return [];
    const head = rows[0].map(h => FIELDS[h.trim()] || null);
    if (!head.includes("title")) throw new Error("no title column");
    return rows.slice(1).map(r => {
      const p = {};
      head.forEach((k, j) => { if (k) p[k] = (r[j] || "").trim(); });
      return p;
    });
  }
  function toPapers(records) {
    const papers = records.map((p, i) => {
      p._i = i;
      p.axisList = splitList(p.axes, /[,;\/|]+/);
      p.branchList = uniq(splitList(p.branches, /[,;\/|]+/).map(b => b.replace(/\s*[(（][^)）]*[)）]\s*$/, "").trim()));
      p.doi = normDoi(p.doi);
      p.year = (p.year || "").replace(/\.0$/, "");
      p.keywordList = uniq(splitList(p.keywords, /[;,，、|]+/));
      p.concepts = p.keywordList.map(resolveConcept);
      // 연결망은 「개념」 종류의 묶음으로만 이어요. 방법·맥락 묶음은 목록 필터에서만 써요.
      p.kwKeys = uniq(p.concepts.filter(c => c.kind === "개념").map(c => c.gkey));
      p.allGroupKeys = uniq(p.concepts.map(c => c.gkey));
      p.isMain = /본류|고전|classic|foundational/i.test(p.era || "");
      p.isDomestic = /국내/.test(p.era || "") || /[가-힣]/.test(p.journal || "");
      p.eraLabel = p.isMain ? "본류" : (p.era ? p.era : "최신");
      p.read = readKind(p.readScope);
      p.acc = accessKind(p.access);
      p.citedFromDois = uniq((String(p.citedFrom || "").match(/10\.\d{4,9}\/[^\s,;)\]]+/g) || []).map(normDoi));
      p.lineageNote = /[가-힣A-Za-z]{2,}/.test(String(p.citedFrom || "").replace(/(https?:\/\/(dx\.)?doi\.org\/)?10\.\d{4,9}\/[^\s,;)\]]+/g, "")) ? p.citedFrom : "";
      p.firstAuthor = String(p.authors || "").split(/[,;]/)[0].trim().toLowerCase();
      p._hay = [p.title, p.branches, p.authors, p.journal, p.year, p.doi, p.keywords, p.aim, p.theory, p.method,
        p.results, p.implications, p.schema].filter(Boolean).join(" \n ").toLowerCase();
      return p;
    }).filter(p => p.title);
    // 개념 묶음: 원래 표기 → 대표 개념 → 묶음. 표에 없는 표기는 그 자체로 하나의 묶음이에요.
    const kw = new Map();
    papers.forEach(p => p.concepts.forEach(c => {
      if (!kw.has(c.gkey)) {
        const gi = SB.conceptGroups.get(c.gkey) || {};
        kw.set(c.gkey, { key: c.gkey, label: c.group, desc: gi.desc || "", kind: c.kind, papers: [], reps: new Map() });
      }
      const e = kw.get(c.gkey);
      if (!e.papers.includes(p)) e.papers.push(p);
      if (!e.reps.has(c.repKey)) e.reps.set(c.repKey, { label: c.rep, papers: [], raws: new Set() });
      const r = e.reps.get(c.repKey);
      if (!r.papers.includes(p)) r.papers.push(p);
      r.raws.add(c.raw);
    }));
    SB.keywords = kw;
    const byDoi = new Map(papers.filter(p => p.doi).map(p => [p.doi.toLowerCase(), p]));
    // 인용 사슬: DOI가 있으면 DOI로, 없으면 본문의 "저자(연도)" 표기로 모은 논문과 잇기
    const byAY = new Map();
    papers.forEach(p => { if (p.firstAuthor && p.year) { const k = p.firstAuthor + "|" + p.year; if (!byAY.has(k)) byAY.set(k, []); byAY.get(k).push(p); } });
    const ayRe = /([A-ZÀ-Þ][A-Za-zÀ-ÿ'’\-]+)(?:\s+et al\.?|\s*(?:&|and)\s*[A-ZÀ-Þ][A-Za-zÀ-ÿ'’\-]+)?\s*[(（]\s*(\d{4})/g;
    papers.forEach(p => {
      const found = p.citedFromDois.map(d => byDoi.get(d.toLowerCase())).filter(Boolean);
      for (const m of String(p.citedFrom || "").matchAll(ayRe)) {
        (byAY.get(m[1].toLowerCase() + "|" + m[2]) || []).forEach(x => found.push(x));
      }
      p.citedFromPapers = [...new Set(found)].filter(x => x !== p);
    });
    SB.byDoi = byDoi;
    return papers;
  }

  // ---------- 개념 묶음 표 ----------
  SB.conceptMap = new Map(); SB.conceptGroups = new Map();
  function resolveConcept(label) {
    const hit = SB.conceptMap.get(normKey(label));
    const rep = hit ? hit.rep : label, group = hit ? hit.group : rep, kind = hit ? hit.kind : "개념";
    return { raw: label, rep, repKey: normKey(rep), group, gkey: normKey(group), kind };
  }
  SB.resolveConcept = resolveConcept;
  async function loadConcepts() {
    const srcs = [];
    if (CFG.SHEET_ID && CFG.CONCEPTS_GID) srcs.push(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.SHEET_ID)}/gviz/tq?tqx=out:csv&headers=1&gid=${encodeURIComponent(CFG.CONCEPTS_GID)}`);
    if (CFG.CONCEPTS_FALLBACK_CSV) srcs.push(CFG.CONCEPTS_FALLBACK_CSV);
    for (const u of srcs) {
      try {
        const rows = parseCSV(await fetchText(u));
        const h = rows[0].map(x => x.trim().normalize("NFC"));
        const ix = (n) => h.indexOf(n);
        const [iR, iP, iG, iK, iD] = [ix("원래 표기"), ix("대표 개념"), ix("묶음"), ix("종류"), ix("묶음 설명")];
        if (iR < 0 || iG < 0) continue;
        const map = new Map(), groups = new Map();
        rows.slice(1).forEach(r => {
          const raw = (r[iR] || "").trim().normalize("NFC"); if (!raw) return;
          const group = (r[iG] || "").trim().normalize("NFC") || raw;
          const rep = (iP >= 0 && (r[iP] || "").trim().normalize("NFC")) || raw;
          const kind = (iK >= 0 && (r[iK] || "").trim()) || "개념";
          map.set(normKey(raw), { rep, group, kind });
          const gk = normKey(group);
          if (!groups.has(gk)) groups.set(gk, { label: group, kind, desc: "" });
          const d = iD >= 0 ? (r[iD] || "").trim() : "";
          if (d && !groups.get(gk).desc) groups.get(gk).desc = d;
        });
        if (map.size) { SB.conceptMap = map; SB.conceptGroups = groups; return; }
      } catch (_) { /* 다음 출처로 */ }
    }
  }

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
    // 시트와 저장소 CSV를 함께 읽고 DOI(없으면 제목)로 합쳐요. 같은 논문이면 시트 쪽을 써요.
    const got = await Promise.allSettled(sources.map(u => fetchText(u).then(t => rowsToRecords(parseCSV(t)))));
    if (!got.some(g => g.status === "fulfilled")) throw got[0] ? got[0].reason : new Error("no source");
    const trash = await SB.trashReady;
    const pdfs = await SB.pdfReady;
    const seen = new Set(), merged = [];
    got.forEach(g => (g.status === "fulfilled" ? g.value : []).forEach(r => {
      if (!r.title) return;
      if (trash.has(paperKey(r))) return;
      const id = (normDoi(r.doi) || r.title).toLowerCase();
      if (seen.has(id)) return;
      seen.add(id); r.pdf = pdfs.get(paperKey(r)) || null; merged.push(r);
    }));
    await conceptsReady;
    return toPapers(merged);
  }
  const conceptsReady = loadConcepts();

  // ---------- 휴지통과 관리 모드 ----------
  // 지운 항목은 시트 「휴지통」 탭에 남아요. 시트와 저장소 파일 어디에 있든 휴지통에 있으면 보이지 않아요.
  // 지우기는 서신 비밀 문구를 아는 사람만, 답장 창구(Apps Script)를 거쳐서 해요.
  const SECRET_KEY = "sb-reply-secret", LOCAL_TRASH = "sb-trash-local";
  const ls = {
    get: (k) => { try { return localStorage.getItem(k) || ""; } catch (_) { return ""; } },
    set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (_) {} }
  };
  function paperKey(r) {
    const d = normDoi(r.doi).toLowerCase();
    return d ? "paper:" + d : "paper:t:" + String(r.title || "").normalize("NFC").trim().toLowerCase();
  }
  const localTrash = () => { try { return JSON.parse(ls.get(LOCAL_TRASH) || "[]"); } catch (_) { return []; } };
  async function loadTrash() {
    const set = new Set(localTrash());
    if (CFG.SHEET_ID && CFG.TRASH_GID) {
      try {
        const rows = parseCSV(await fetchText(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.SHEET_ID)}/gviz/tq?tqx=out:csv&headers=1&gid=${encodeURIComponent(CFG.TRASH_GID)}`));
        const h = (rows[0] || []).map(x => x.trim().normalize("NFC"));
        const iKind = h.indexOf("종류"), iKey = h.indexOf("키");
        if (iKind >= 0 && iKey >= 0) rows.slice(1).forEach(r => {
          const v = String(r[iKey] || "").normalize("NFC").trim().toLowerCase(); if (!v) return;
          set.add((String(r[iKind] || "").trim() === "학자" ? "scholar:" : "paper:") + v);
        });
      } catch (_) {}
    }
    return set;
  }
  SB.trashReady = loadTrash();
  SB.paperKey = paperKey;

  // ---------- 읽은 범위와 원문 PDF ----------
  // 시트1 「읽은 범위」: 원문 / 일부 원문 / 초록만. 비어 있으면 표식을 달지 않아요.
  // 「원문 PDF」 탭: 사이트에서 올린 원문 PDF 기록. 상태가 "대기"면 다음 날 아침 루틴이 원문 기준으로 다시 써요.
  function readKind(v) {
    const s = String(v || "").replace(/\s+/g, "");
    if (!s) return "";
    if (/초록/.test(s)) return "abstract";
    if (/일부|부분/.test(s)) return "partial";
    if (/원문|전문/.test(s)) return "full";
    return "";
  }
  SB.readKind = readKind;
  // 시트1 「원문 구하기」: 원문을 아직 다 읽지 못한 논문의 원문을 어디서 구할 수 있는지.
  // 구독 = 학교·도서관 계정이 필요, 무료 PDF = 누구나 내려받지만 체텔 환경은 못 읽어 선생님이 올려야 함,
  // 체텔이 읽음 = 웹에 무료 전문이 있어 아침 루틴이 직접 다시 읽음.
  function accessKind(v) {
    const s = String(v || "").replace(/\s+/g, "");
    if (!s) return "";
    if (/구독|유료/.test(s)) return "sub";
    if (/체텔/.test(s)) return "auto";
    if (/무료|공개/.test(s)) return "freepdf";
    return "";
  }
  const ACCESS_LABEL = { sub: "구독 · PDF 필요", freepdf: "무료 PDF · 올려 주세요", auto: "무료 공개 · 체텔이 다시 읽음" };
  const ACCESS_TODO = {
    sub: "구독 논문이라 공개본이 없어요. 학교나 도서관 계정으로 받은 PDF를 올려 주셔야 원문으로 바뀌어요.",
    freepdf: "로그인 없이 무료로 내려받을 수 있지만, 체텔 환경은 내려받은 파일을 읽지 못해요. 내려받아 여기 올려 주시면 원문으로 바뀌어요.",
    auto: "웹에 무료 전문이 있어서 선생님이 올리지 않아도 아침 루틴이 다시 읽어 원문으로 고쳐요. 먼저 바꾸고 싶으면 올려 주셔도 돼요."
  };
  const READ_LABEL = { full: "원문 읽음", partial: "일부만 읽음", abstract: "초록만 읽음" };
  async function loadPdfs() {
    const map = new Map();
    if (!(CFG.SHEET_ID && CFG.PDF_GID)) return map;
    try {
      const rows = parseCSV(await fetchText(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(CFG.SHEET_ID)}/gviz/tq?tqx=out:csv&headers=1&gid=${encodeURIComponent(CFG.PDF_GID)}`));
      const h = (rows[0] || []).map(x => x.trim().normalize("NFC"));
      const iDate = h.indexOf("올린 날짜"), iDoi = h.indexOf("DOI"), iTitle = h.indexOf("제목"), iState = h.indexOf("상태"), iDone = h.indexOf("반영 날짜"), iMemo = h.indexOf("메모");
      if (iDoi < 0) return map;
      // 같은 논문을 여러 번 올리면 마지막 줄을 써요.
      rows.slice(1).forEach(r => {
        const key = paperKey({ doi: r[iDoi], title: iTitle >= 0 ? r[iTitle] : "" });
        if (key === "paper:t:") return;
        map.set(key, { date: (r[iDate] || "").trim(), status: (iState >= 0 ? r[iState] : "").trim(), done: (iDone >= 0 ? r[iDone] : "").trim(), memo: (iMemo >= 0 ? r[iMemo] : "").trim() });
      });
    } catch (_) {}
    return map;
  }
  SB.pdfReady = loadPdfs();
  const PDF_MAX_MB = 50;
  const PDF_SINGLE = 8 * 1024 * 1024; // 이보다 크면 8MB 조각으로 나눠 보내요.
  const UP_ERR = {
    secret: "비밀 문구가 맞지 않아요. 아래 관리 잠금을 다시 풀어 주세요.",
    locked: "비밀 문구가 여러 번 틀려서 한 시간 동안 잠겨 있어요.",
    no_secret: "답장 창구에 비밀 문구가 아직 설정되지 않았어요.",
    no: "답장 창구 스크립트를 새 버전으로 배포해야 PDF를 받을 수 있어요.",
    expired: "올리는 도중 시간이 너무 지났어요. 처음부터 다시 올려 주세요.",
    order: "조각 순서가 꼬였어요. 처음부터 다시 올려 주세요.",
    empty: "파일이 비어 있어요.",
    too_big: `PDF가 너무 커요. ${PDF_MAX_MB}MB 이하로 올려 주세요.`,
    not_pdf: "PDF 파일이 아닌 것 같아요.",
    not_found: "시트에서 이 논문을 찾지 못했어요. 시트에 있는 논문만 올릴 수 있어요.",
    folder_shared: "Drive의 「Zettel」 폴더가 공유되어 있어 받지 않았어요. 폴더 공유를 끈 뒤 다시 올려 주세요.",
    key: "논문 정보가 이상해요. 새로 고친 뒤 다시 해 주세요.",
    server: "올리지 못했어요. 잠시 뒤에 다시 해 주세요."
  };
  function readFileB64(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result || "").replace(/^data:[^,]*,/, ""));
      fr.onerror = () => rej(fr.error);
      fr.readAsDataURL(file);
    });
  }
  async function uploadPdf(p, file, onProgress) {
    const secret = ls.get(SECRET_KEY);
    if (!secret) return { ok: false, msg: UP_ERR.secret };
    if (!file) return { ok: false, msg: "PDF 파일을 골라 주세요." };
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return { ok: false, msg: UP_ERR.not_pdf };
    if (file.size > PDF_MAX_MB * 1024 * 1024) return { ok: false, msg: UP_ERR.too_big };
    const key = { doi: p.doi || "", title: p.doi ? "" : p.title };
    const fail = (r) => {
      const err = (r && r.error) || "server";
      if (err === "secret" || err === "locked") { ls.set(SECRET_KEY, ""); renderAdmin(); }
      return { ok: false, msg: UP_ERR[err] || UP_ERR.server };
    };
    if (file.size <= PDF_SINGLE) {
      let data;
      try { data = await readFileB64(file); } catch (_) { return { ok: false, msg: "파일을 읽지 못했어요." }; }
      const r = await post({ secret, action: "upload", ...key, data });
      return r && r.ok ? { ok: true, date: r.date } : fail(r);
    }
    // 큰 파일: 시작을 알리고, 8MB 조각을 순서대로 보내요. 조각 하나가 실패하면 두 번까지 다시 보내요.
    const start = await post({ secret, action: "upload_start", ...key, size: file.size });
    if (!(start && start.ok)) return fail(start);
    const chunk = Number(start.chunk) || PDF_SINGLE;
    const total = Math.ceil(file.size / chunk);
    let offset = 0, tries = 0;
    while (offset < file.size) {
      if (onProgress) onProgress(Math.floor(offset / chunk) + 1, total);
      let data;
      try { data = await readFileB64(file.slice(offset, Math.min(offset + chunk, file.size))); } catch (_) { return { ok: false, msg: "파일을 읽지 못했어요." }; }
      const r = await post({ secret, action: "upload_chunk", id: start.id, offset, data });
      if (r && r.ok && r.done) return { ok: true, date: r.date };
      if (r && r.ok) { offset = Number(r.got); tries = 0; continue; }
      if (r && r.error === "order" && typeof r.got === "number" && tries < 2) { offset = r.got; tries++; continue; }
      if ((!r || r.error === "server") && tries < 2) { tries++; continue; }
      return fail(r);
    }
    return { ok: false, msg: UP_ERR.server };
  }

  function pdfPending(p) { return !!(p.pdf && /대기/.test(p.pdf.status) && p.read !== "full"); }
  function readBadge(p) {
    if (pdfPending(p)) return `<span class="badge rs rs-wait" title="원문 PDF를 받았고, 다음 날 아침 원문 기준으로 다시 써요">원문 반영 대기</span>`;
    if (p.read === "abstract" || p.read === "partial") return `<span class="badge rs rs-${p.read}" title="체텔이 이 논문을 어디까지 읽었는지">${READ_LABEL[p.read]}</span>${accessBadge(p)}`;
    return "";
  }
  function accessBadge(p) {
    return p.acc && p.read !== "full" ? `<span class="badge rs ac-${p.acc}" title="${esc(p.accessNote || "원문을 어디서 구할 수 있는지")}">${ACCESS_LABEL[p.acc]}</span>` : "";
  }
  function pdfSectionHTML(p) {
    const label = p.read ? READ_LABEL[p.read] : "";
    const tag = pdfPending(p) ? `<span class="badge rs rs-wait">원문 반영 대기</span>` : p.read ? `<span class="badge rs rs-${p.read}">${label}</span>` : "";
    if (p.read === "full") return "";
    if (!p.read && !p.pdf) return "";
    let body = "";
    if (pdfPending(p)) {
      body = `<p>${esc(p.pdf.date || "")}에 원문 PDF를 받았어요. 다음 날 아침 체텔이 원문을 읽고 요약, 도식, 결과 표, 키워드를 원문 기준으로 다시 써요.</p>`;
    } else if (p.pdf && /못/.test(p.pdf.status)) {
      body = `<p>올린 PDF를 읽지 못했어요${p.pdf.memo ? `: ${esc(p.pdf.memo)}` : ""}. 다른 파일로 다시 올려 주세요.</p>`;
    } else {
      body = p.read === "abstract"
        ? `<p>이 요약은 원문이 아니라 초록과 서지만 보고 썼어요. 원문 PDF를 올려 주시면 다음 날 아침 원문 기준으로 다시 써요.</p>`
        : `<p>원문의 일부만 읽고 쓴 요약이에요. 원문 PDF를 올려 주시면 다음 날 아침 원문 기준으로 다시 써요.</p>`;
      if (p.acc) body += `<p class="pdf-access">${accessBadge(p)} ${esc(ACCESS_TODO[p.acc])}${p.accessNote ? `<br><span class="pdf-where">원문 위치: ${esc(p.accessNote)}</span>` : ""}</p>`;
    }
    // 원문 PDF가 이미 와서 반영을 기다리면 올리기 칸 대신 「반영 대기」 안내만 보여요.
    // 루틴이 원문으로 다시 써서 읽은 범위가 「원문」이 되면 이 칸과 배지는 통째로 사라져요(위의 p.read === "full").
    const form = pdfPending(p) ? "" : SB.admin.on()
      ? `<form class="pdf-form" novalidate>
          <label class="pdf-pick"><input type="file" accept="application/pdf,.pdf" aria-label="원문 PDF 고르기"><span class="pdf-name">PDF 고르기</span></label>
          <button type="submit" class="btn primary">원문 PDF 올리기</button>
          <p class="lt-form-msg" role="status"></p>
          <p class="pdf-note">${PDF_MAX_MB}MB까지. 선생님 Google Drive의 비공개 「Zettel」 폴더에 APA 파일명으로 저장되고, 사이트에는 올라가지 않아요.</p>
        </form>`
      : `<p class="pdf-note">원문 PDF는 페이지 맨 아래 「관리 잠금 풀기」로 잠금을 푼 뒤 여기서 올릴 수 있어요.</p>`;
    return `<section class="sec pdfup"><h3>원문 PDF ${tag}</h3>${body}${form}</section>`;
  }
  function bindPdfForm(p) {
    const f = $("#d-body .pdf-form"); if (!f) return;
    const input = f.querySelector('input[type="file"]'), name = f.querySelector(".pdf-name"), msg = f.querySelector(".lt-form-msg"), btn = f.querySelector('button[type="submit"]');
    input.addEventListener("change", () => { name.textContent = input.files[0] ? input.files[0].name : "PDF 고르기"; });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      btn.disabled = true; msg.className = "lt-form-msg"; msg.textContent = "올리는 중… 큰 파일은 몇십 초 걸려요.";
      const r = await uploadPdf(p, input.files[0], (i, n) => { msg.textContent = `올리는 중… ${i}/${n} 조각`; });
      if (r.ok) {
        p.pdf = { date: r.date || "", status: "대기", done: "", memo: "" };
        render();
        const y = $("#detail").scrollTop; openDetail(p); $("#detail").scrollTop = y;
        return;
      }
      btn.disabled = false; msg.className = "lt-form-msg err"; msg.textContent = r.msg;
    });
  }
  const DEL_ERR = {
    secret: "비밀 문구가 맞지 않아요. 이 기기에 저장된 문구를 지웠으니 아래에서 잠금을 다시 풀어 주세요.",
    locked: "비밀 문구가 여러 번 틀려서 한 시간 동안 잠겨 있어요.",
    no_secret: "답장 창구에 비밀 문구가 아직 설정되지 않았어요.",
    no: "답장 창구 스크립트를 새 버전으로 바꿔야 지울 수 있어요.",
    empty: "답장 창구 스크립트를 새 버전으로 바꿔야 지울 수 있어요.",
    server: "지우지 못했어요. 잠시 뒤에 다시 해 주세요."
  };
  async function post(body) {
    const ep = String(CFG.REPLY_ENDPOINT || "").trim();
    if (!ep) return { ok: false, error: "server" };
    try {
      const res = await fetch(ep, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
      return await res.json();
    } catch (_) { return { ok: false, error: "server" }; }
  }
  SB.admin = {
    on: () => !!ls.get(SECRET_KEY),
    // kind: "paper" | "scholar". 성공하면 이 기기에서도 바로 숨겨요.
    async remove(kind, key, name) {
      const secret = ls.get(SECRET_KEY);
      if (!secret) return { ok: false, msg: DEL_ERR.secret };
      const r = await post({ secret, action: "delete", kind, key, name });
      if (r && r.ok) {
        const k = (kind === "scholar" ? "scholar:" : "paper:") + String(r.key || key).toLowerCase();
        ls.set(LOCAL_TRASH, JSON.stringify([...new Set([...localTrash(), k])].slice(-300)));
        return { ok: true };
      }
      const err = (r && r.error) || "server";
      if (err === "secret" || err === "locked") { ls.set(SECRET_KEY, ""); renderAdmin(); }
      return { ok: false, msg: DEL_ERR[err] || DEL_ERR.server };
    }
  };
  SB.post = post;
  SB.secret = () => ls.get(SECRET_KEY);
  // 비밀 문구가 틀렸거나 잠겼다는 답을 받으면 이 기기의 문구를 지우고 잠금 칸을 다시 그려요.
  // 메모상자처럼 화면 안에서 잠금을 풀 때 써요. 맞으면 이 기기에 문구를 저장해요.
  SB.unlock = async (secret) => {
    const r = await post({ secret, action: "check" });
    if (r && r.ok) { ls.set(SECRET_KEY, secret); return { ok: true }; }
    return { ok: false, msg: DEL_ERR[(r && r.error) || "server"] || DEL_ERR.server };
  };
  SB.adminReset = () => { ls.set(SECRET_KEY, ""); renderAdmin(); };
  SB.reloadClean = () => { history.replaceState(null, "", location.pathname + location.search); location.reload(); };
  function renderAdmin(msg, cls) {
    const box = $("#admin-lock"); if (!box) return;
    box.innerHTML = SB.admin.on()
      ? `관리 모드 켜짐 · <button type="button" class="linkish" data-admin-off>잠그기</button>`
      : `<button type="button" class="linkish" data-admin-open>관리 잠금 풀기</button>
         <form class="admin-form" hidden><input type="password" class="lt-secret" placeholder="서신 비밀 문구" autocomplete="current-password" aria-label="서신 비밀 문구"><button type="submit" class="btn">풀기</button></form>`;
    if (msg) box.insertAdjacentHTML("beforeend", `<p class="lt-form-msg${cls ? " " + cls : ""}">${esc(msg)}</p>`);
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-admin-open]")) { const f = $("#admin-lock .admin-form"); if (f) { f.hidden = !f.hidden; if (!f.hidden) f.querySelector("input").focus(); } return; }
    if (e.target.closest("[data-admin-off]")) { ls.set(SECRET_KEY, ""); SB.reloadClean(); }
  });
  document.addEventListener("submit", async (e) => {
    const f = e.target.closest("#admin-lock .admin-form"); if (!f) return;
    e.preventDefault();
    const i = f.querySelector("input"), secret = i.value.trim();
    if (!secret) { i.focus(); return; }
    f.querySelector("button").disabled = true;
    const r = await post({ secret, action: "check" });
    if (r && r.ok) { ls.set(SECRET_KEY, secret); location.reload(); return; }
    renderAdmin(DEL_ERR[(r && r.error) || "server"] || DEL_ERR.server, "err");
  });

  // ---------- 도우미 ----------
  const uniq = (arr) => [...new Set(arr.filter(Boolean))];
  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function hl(s) {
    const t = esc(s); const q = state.q.trim();
    if (!q) return t;
    const terms = q.split(/\s+/).filter(Boolean).map(w => esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return t.replace(new RegExp("(" + terms.join("|") + ")", "gi"), "<mark>$1</mark>");
  }
  function axisClass(a) {
    const n = a.replace(/\s/g, "");
    if (n.includes("피드백")) return "ax1";
    if (n.includes("페이딩")) return "ax2";
    if (n.includes("주체") || n.toUpperCase().includes("SRL")) return "ax3";
    return "";
  }
  // 이론 갈래 색: 이름의 핵심 낱말로 고르고, 처음 보는 갈래는 이름으로 색을 정해요.
  const BRANCH_COLORS = [
    [/피드백|평가|assess|feedback/i, "#4fd1b0"],
    [/SRL|자기조절|메타인지|metacog/i, "#b39dff"],
    [/학습분석|analytics|데이터/i, "#64b5f6"],
    [/생성형/, "#7986cb"],
    [/AIED|ITS|지능형|튜터|인공지능/i, "#f5b056"],
    [/동기|motiv|정서|affect/i, "#ff8a80"],
    [/사회문화|CSCL|협력|협동|social/i, "#f48fb1"],
    [/인지부하|멀티미디어|cognitive load|multimedia|인지주의/i, "#9ccc65"],
    [/연결주의|connectiv/i, "#4dd0e1"],
    [/구성주의|constructiv/i, "#e6a96b"],
    [/교수설계|instructional design|설계 이론/i, "#fff176"],
    [/게임|game/i, "#ff7043"],
    [/교사교육|TPACK/i, "#80cbc4"],
    [/원격|온라인|online|distance/i, "#90a4ae"],
    [/수용|통합|TAM|adoption/i, "#bcaaa4"],
    [/DBR|DDR|설계기반|개발연구/i, "#ce93d8"],
    [/행동주의|behavio/i, "#ef9a9a"]
  ];
  const branchColorCache = new Map();
  function branchColor(name) {
    if (!name) return "#8fa3bf";
    if (branchColorCache.has(name)) return branchColorCache.get(name);
    const hit = BRANCH_COLORS.find(([re]) => re.test(name));
    let c = hit && hit[1];
    if (!c) { let h = 0; for (const ch of name) h = (h * 31 + ch.codePointAt(0)) % 360; c = `hsl(${h} 70% 70%)`; }
    branchColorCache.set(name, c); return c;
  }
  function branchStats(papers) {
    const m = new Map();
    papers.forEach(p => p.branchList.forEach(b => m.set(b, (m.get(b) || 0) + 1)));
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }
  const branchBadge = (b) => `<span class="badge br" style="--c:${branchColor(b)}">${esc(b)}</span>`;
  const doiUrl = (d) => "https://doi.org/" + d.split("/").map(encodeURIComponent).join("/").replace(/%2F/g, "/");
  function badges(p) {
    return `<div class="badges">${p.isMain ? '<span class="badge classic">본류</span>' : ""}${p.branchList.map(branchBadge).join("")}${readBadge(p)}</div>`;
  }
  function axisLine(p) {
    return p.axisList.length ? `<div class="axisline"><span>선생님의 축</span>${p.axisList.map(a => `<i class="${axisClass(a)}">${esc(a)}</i>`).join("")}</div>` : "";
  }
  function shortAuthors(a) {
    const s = String(a || ""); const parts = s.split(/,\s*(?=[A-ZÀ-ÿ][^,]*\.)|;\s*|\s&\s/);
    return parts.length > 3 ? s.split(",")[0] + " 외" : s;
  }
  Object.assign(SB, { esc, axisClass, doiUrl, normKey, normDoi, shortAuthors, branchColor, branchStats, branchBadge, parseCSV, fetchText });

  // ---------- 목록 ----------
  function fillSelect(sel, values, labels) {
    const el = $(sel); const cur = el.value;
    el.innerHTML = '<option value="">전체</option>' + values.map((v, i) => `<option value="${esc(v)}">${esc(labels ? labels[i] : v)}</option>`).join("");
    el.value = values.includes(cur) ? cur : "";
  }
  function buildControls() {
    const ps = state.papers;
    $("#branch-chips").innerHTML = branchStats(ps).map(([b, n]) =>
      `<button type="button" class="chip" style="--c:${branchColor(b)}" aria-pressed="${state.branches.has(b)}" data-branch="${esc(b)}"><i></i>${esc(b)}<small>${n}</small></button>`).join("");
    fillSelect("#axis", uniq([...AXES.filter(a => ps.some(p => p.axisList.includes(a))), ...ps.flatMap(p => p.axisList)]));
    fillSelect("#journal", uniq(ps.map(p => p.journal)).sort((a, b) => a.localeCompare(b)));
    fillSelect("#year", uniq(ps.map(p => p.year)).sort().reverse());
    fillSelect("#era", uniq(ps.map(p => p.eraLabel)).sort());
    // 반영 대기는 아직 0편이어도 늘 고를 수 있게 둬요.
    const rv = [...["full", "partial", "abstract"].filter(k => ps.some(p => p.read === k)), "wait"];
    const av = ["sub", "freepdf", "auto"];
    const accN = (k) => ps.filter(p => p.acc === k && p.read !== "full" && !pdfPending(p)).length;
    fillSelect("#access", av, av.map(k => `${ACCESS_LABEL[k]} (${accN(k)})`));
    fillSelect("#read", rv, rv.map(k => k === "wait" ? `원문 반영 대기 (${ps.filter(pdfPending).length})` : `${READ_LABEL[k]} (${ps.filter(p => p.read === k).length})`));
    const kindOrder = { "개념": 0, "방법": 1, "맥락": 2 };
    const kws = [...SB.keywords.values()].sort((a, b) => (kindOrder[a.kind] ?? 3) - (kindOrder[b.kind] ?? 3) || b.papers.length - a.papers.length || a.label.localeCompare(b.label));
    fillSelect("#kw", kws.map(k => k.key), kws.map(k => `${k.kind !== "개념" ? k.kind + " · " : ""}${k.label} (${k.papers.length})`));
  }
  function filtered() {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    const out = state.papers.filter(p =>
      words.every(w => p._hay.includes(w)) &&
      (!state.branches.size || [...state.branches].some(b => p.branchList.includes(b))) &&
      (!state.axis || p.axisList.includes(state.axis)) &&
      (!state.journal || p.journal === state.journal) &&
      (!state.year || p.year === state.year) &&
      (!state.era || p.eraLabel === state.era) &&
      (!state.read || (state.read === "wait" ? pdfPending(p) : p.read === state.read)) &&
      (!state.access || (p.acc === state.access && p.read !== "full" && !pdfPending(p))) &&
      (!state.kw || p.allGroupKeys.includes(state.kw)));
    const by = {
      "date-desc": (a, b) => (b.date || "").localeCompare(a.date || "") || b._i - a._i,
      "date-asc": (a, b) => (a.date || "").localeCompare(b.date || "") || a._i - b._i,
      "year-desc": (a, b) => (b.year || "").localeCompare(a.year || ""),
      "year-asc": (a, b) => (a.year || "9999").localeCompare(b.year || "9999"),
      "title": (a, b) => a.title.localeCompare(b.title)
    }[state.sort];
    return out.sort(by);
  }
  function renderStats() {
    const ps = state.papers, bs = branchStats(ps);
    const tiles = [
      ["읽은 논문", ps.length, "편"], ["생각의 갈래", bs.length, "갈래"],
      ["개념 묶음", [...SB.keywords.values()].filter(k => k.kind === "개념").length, "개"], ["거슬러 간 뿌리", ps.filter(p => p.isMain).length, "편"]
    ];
    $("#stats").innerHTML = tiles.map(([l, n, u]) => `<div class="tile"><span class="tl">${l}</span><b>${n}</b><span class="tu">${u}</span></div>`).join("");
    const total = bs.reduce((a, [, n]) => a + n, 0) || 1;
    $("#branchbar").innerHTML = bs.length ? `
      <div class="bar" role="img" aria-label="생각의 갈래 분포">${bs.map(([b, n]) => `<span style="--c:${branchColor(b)};flex:${n}" title="${esc(b)} ${n}편"></span>`).join("")}</div>
      <div class="bar-legend">${bs.map(([b, n]) => `<button type="button" data-goto-branch="${esc(b)}" style="--c:${branchColor(b)}"><i></i>${esc(b)}<b>${n}</b></button>`).join("")}</div>` : "";
  }
  function render() {
    const list = filtered(); const total = state.papers.length;
    $("#status").textContent = !total ? "아직 쌓인 논문이 없어요. 아침 요약이 시트에 기록되면 여기에 나타나요."
      : list.length === total ? `전체 ${total}편` : `${total}편 중 ${list.length}편`;
    $("#list").innerHTML = list.map(p => `
      <article class="card${p.isMain ? " classic" : ""}" data-i="${p._i}" tabindex="0" style="--c:${branchColor(p.branchList[0])}">
        ${badges(p)}
        <h2>${p.doi ? `<a href="${doiUrl(p.doi)}" target="_blank" rel="noopener" title="원문 열기 (DOI)">${hl(p.title)}</a>` : hl(p.title)}</h2>
        <div class="meta">${hl(shortAuthors(p.authors))}${p.year ? ` (${esc(p.year)})` : ""}${p.journal ? " · <i>" + hl(p.journal) + "</i>" : ""}</div>
        ${p.aim ? `<p class="preview">${hl(p.aim)}</p>` : ""}
        ${p.keywordList.length ? `<div class="kwrow">${p.keywordList.slice(0, 5).map(k => `<span>${hl(k)}</span>`).join("")}${p.keywordList.length > 5 ? `<span class="more">+${p.keywordList.length - 5}</span>` : ""}</div>` : ""}
        <div class="card-foot">${axisLine(p)}<span class="read-date">${p.date ? esc(p.date) + " 읽음" : ""}</span></div>
      </article>`).join("");
  }

  // 「결과 표」 칸: "|"로 시작하는 줄은 표의 행(첫 줄이 머리글), 나머지 줄은 표 아래 메모로 보여요.
  function resultsTableHTML(text) {
    const src = String(text || "").trim();
    if (!src) return "";
    let html = "", rows = [];
    const flush = () => {
      if (!rows.length) return;
      const cells = rows.map(l => l.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(c => c.trim()));
      const [h, ...b] = cells;
      html += `<div class="nt-tablewrap"><table class="nt-table rt-table"><thead><tr>${h.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${b.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      rows = [];
    };
    src.split(/\n/).forEach(l => {
      if (/^\s*\|/.test(l)) rows.push(l);
      else { flush(); if (l.trim()) html += `<p class="rt-note">${esc(l.trim())}</p>`; }
    });
    flush();
    return html ? `<section class="sec rt"><h3>결과 한눈에</h3>${html}</section>` : "";
  }

  // ---------- 상세 ----------
  function openDetail(p) {
    SB.detailPaper = p;
    const al = SB.authorLinkify ? SB.authorLinkify(esc(p.authors || ""), p.doi) : { html: esc(p.authors || ""), missed: [] };
    const cite = `${al.html}${p.year ? ` (${esc(p.year)})` : ""}${p.journal ? ". <i>" + esc(p.journal) + "</i>" : ""}${p.doi ? `. <a href="${doiUrl(p.doi)}" target="_blank" rel="noopener">doi:${esc(p.doi)}</a>` : ""}`;
    const linked = p.citedFromPapers.length ? `<p class="lineage-links">${p.citedFromPapers.map(x => `<a href="#p${x._i}" data-open="${x._i}">${esc(shortAuthors(x.authors))}${x.year ? ` (${esc(x.year)})` : ""}</a>`).join(" · ")}</p>` : "";
    const lineage = p.lineageNote ? `<section class="sec"><h3>인용 사슬</h3><p>${esc(p.lineageNote)}</p>${linked}</section>` : p.citedFromDois.length ? `<section class="sec"><h3>인용 사슬</h3><p>${p.citedFromDois.map(d => {
      const src = SB.byDoi && SB.byDoi.get(d.toLowerCase());
      return src ? `<a href="#p${src._i}" data-open="${src._i}">${esc(src.title)}</a>에서 거슬러 올라옴` : `<a href="${doiUrl(d)}" target="_blank" rel="noopener">doi:${esc(d)}</a>에서 거슬러 올라옴`;
    }).join("<br>")}</p></section>` : "";
    const descendants = state.papers.filter(x => x.citedFromPapers && x.citedFromPapers.includes(p));
    const desc = descendants.length ? `<section class="sec"><h3>이 논문을 인용 사슬로 잇는 논문</h3><p>${descendants.map(x => `<a href="#p${x._i}" data-open="${x._i}">${esc(x.title)}</a>`).join("<br>")}</p></section>` : "";
    $("#d-body").innerHTML = `
      <h2 class="d-title" id="d-title">${p.doi ? `<a href="${doiUrl(p.doi)}" target="_blank" rel="noopener">${esc(p.title)}</a>` : esc(p.title)}</h2>
      <p class="d-cite">${cite}</p>
      ${al.missed.length ? `<p class="d-scholars">학자 사전: ${al.missed.map(s => `<a href="#s-${encodeURIComponent(s.id)}" data-scholar="${esc(s.id)}">${esc(s.name)}</a>`).join(" · ")}</p>` : ""}
      ${badges(p)}${axisLine(p)}
      ${p.keywordList.length ? `<div class="kwcloud" style="margin-top:10px">${p.concepts.map(c => `<button type="button" class="kwbtn" data-kw="${esc(c.gkey)}" title="${esc(c.kind)} 묶음: ${esc(c.group)}">${esc(c.raw)}</button>`).join("")}</div>` : ""}
      ${SB.figureHTML ? SB.figureHTML(p.figure, p.figureNote, "체텔이 그린 도식") : ""}
      ${SECTIONS.filter(([k]) => p[k]).map(([k, label, cls]) => `
        <section class="sec${cls ? " " + cls : ""}"><h3>${label}</h3><p>${k !== "scope" && SB.termLinkify ? SB.termLinkify(esc(p[k])) : esc(p[k])}</p></section>${k === "results" ? resultsTableHTML(p.resultsTable) : ""}`).join("")}
      ${pdfSectionHTML(p)}
      ${SB.memoPaperHTML ? SB.memoPaperHTML(p) : ""}
      ${lineage}${desc}
      <div class="d-actions">
        ${p.doi ? `<a class="btn primary" href="${doiUrl(p.doi)}" target="_blank" rel="noopener">원문 보기</a>` : ""}
        <button type="button" class="btn" id="copy-apa">APA 서지 복사</button>
        <button type="button" class="btn" id="copy-link">이 논문 링크 복사</button>
        <button type="button" class="btn" id="to-graph">연결망에서 보기</button>
        ${SB.admin.on() ? `<button type="button" class="btn danger" id="del-paper">이 논문 지우기</button>` : ""}
      </div>
      ${SB.admin.on() ? `<p class="lt-form-msg" id="del-paper-msg" role="status"></p>` : ""}`;
    $("#copy-apa").onclick = (e) => copy(apaCite(p), e.target);
    $("#copy-link").onclick = (e) => copy(location.href.split("#")[0] + "#p" + p._i, e.target);
    $("#to-graph").onclick = () => { $("#detail").close(); setView("graph"); SB.focusNode && SB.focusNode("p:" + p._i); };
    const del = $("#del-paper");
    if (del) del.onclick = async () => {
      if (!confirm(`「${p.title}」을(를) 사이트와 시트에서 지울까요?\n시트의 「휴지통」 탭으로 옮겨 두니 나중에 되살릴 수 있어요.`)) return;
      const m = $("#del-paper-msg"); del.disabled = true; m.className = "lt-form-msg"; m.textContent = "지우는 중…";
      const r = await SB.admin.remove("paper", paperKey(p).replace(/^paper:/, ""), p.title);
      if (r.ok) { m.textContent = "지웠어요. 목록을 다시 불러올게요."; setTimeout(SB.reloadClean, 600); return; }
      del.disabled = false; m.className = "lt-form-msg err"; m.textContent = r.msg;
    };
    bindPdfForm(p);
    if (SB.mountFigures) SB.mountFigures($("#d-body"));
    history.replaceState(null, "", "#p" + p._i);
    const d = $("#detail");
    if (!d.open) d.showModal();
    d.scrollTop = 0;
  }
  function apaCite(p) {
    return `${p.authors || ""}${p.year ? ` (${p.year}).` : "."} ${p.title}.${p.journal ? " " + p.journal + "." : ""}${p.doi ? " https://doi.org/" + p.doi : ""}`.trim();
  }
  async function copy(text, btn) {
    try { await navigator.clipboard.writeText(text); const t = btn.textContent; btn.textContent = "복사했어요"; setTimeout(() => btn.textContent = t, 1400); } catch (_) {}
  }
  SB.openDetail = openDetail;
  // 공부노트가 늦게 도착하면 열려 있는 논문 요약에 용어 링크를 다시 그려요.
  SB.refreshDetailTerms = () => { const d = $("#detail"); if (d.open && SB.detailPaper) { const y = d.scrollTop; openDetail(SB.detailPaper); d.scrollTop = y; } };

  // ---------- 보기 전환 ----------
  const VIEWS = ["graph", "list", "letters", "notes", "scholars", "memos"];
  function setView(v) {
    if (!VIEWS.includes(v)) v = "graph";
    document.querySelectorAll(".views [data-view]").forEach(b => b.setAttribute("aria-selected", b.dataset.view === v));
    VIEWS.forEach(x => { const el = $("#view-" + x); if (el) el.hidden = x !== v; });
    if (v === "graph" && SB.onShow) SB.onShow();
    if (v === "letters" && SB.onLettersShow) SB.onLettersShow();
    if (v === "notes" && SB.onNotesShow) SB.onNotesShow();
    if (v === "scholars" && SB.onScholarsShow) SB.onScholarsShow();
    if (v === "memos" && SB.onMemosShow) SB.onMemosShow();
    try { localStorage.setItem("sb-view", v); } catch (_) {}
  }
  SB.setView = setView;

  // ---------- 이벤트 ----------
  document.querySelector(".views").addEventListener("click", (e) => {
    const b = e.target.closest("[data-view]"); if (b) setView(b.dataset.view);
  });
  let timer;
  $("#q").addEventListener("input", (e) => { clearTimeout(timer); timer = setTimeout(() => { state.q = e.target.value; render(); }, 120); });
  $("#branchbar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-goto-branch]"); if (!b) return;
    setView("graph"); SB.focusNode && SB.focusNode("b:" + b.dataset.gotoBranch);
  });
  $("#branch-chips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-branch]"); if (!b) return;
    const a = b.dataset.branch; state.branches.has(a) ? state.branches.delete(a) : state.branches.add(a);
    b.setAttribute("aria-pressed", state.branches.has(a)); render();
  });
  [["#journal", "journal"], ["#year", "year"], ["#era", "era"], ["#read", "read"], ["#access", "access"], ["#kw", "kw"], ["#axis", "axis"], ["#sort", "sort"]].forEach(([s, k]) =>
    $(s).addEventListener("change", (e) => { state[k] = e.target.value; render(); }));
  $("#reset").addEventListener("click", () => {
    Object.assign(state, { q: "", journal: "", year: "", era: "", read: "", access: "", kw: "", axis: "", sort: "date-desc" }); state.branches.clear();
    $("#q").value = ""; ["#journal", "#year", "#era", "#read", "#access", "#kw", "#axis"].forEach(s => $(s).value = ""); $("#sort").value = "date-desc";
    buildControls(); render();
  });
  $("#list").addEventListener("click", (e) => {
    if (e.target.closest("a")) return;
    const c = e.target.closest(".card"); if (!c) return;
    const p = state.papers.find(x => x._i === +c.dataset.i); if (p) openDetail(p);
  });
  $("#list").addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.target.closest("a")) return;
    const c = e.target.closest(".card"); if (!c) return;
    const p = state.papers.find(x => x._i === +c.dataset.i); if (p) openDetail(p);
  });
  const dlg = $("#detail");
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg || e.target.closest("[data-close]")) return dlg.close();
    const o = e.target.closest("[data-open]");
    if (o) { e.preventDefault(); const p = state.papers.find(x => x._i === +o.dataset.open); if (p) openDetail(p); return; }
    const k = e.target.closest("[data-kw]");
    if (k) {
      dlg.close();
      const e = SB.keywords.get(k.dataset.kw);
      if (e && e.kind !== "개념") { state.kw = e.key; $("#kw").value = e.key; render(); setView("list"); return; }
      setView("graph"); SB.focusNode && SB.focusNode("k:" + k.dataset.kw);
    }
  });
  dlg.addEventListener("close", () => history.replaceState(null, "", location.pathname + location.search));

  // ---------- 시작 ----------
  if (CFG.TITLE) { document.title = CFG.TITLE; $("#site-title").textContent = CFG.TITLE; }
  let initial = "graph";
  try { initial = localStorage.getItem("sb-view") || "graph"; } catch (_) {}
  if (/^#(letters|mind|l\d+)$/.test(location.hash)) initial = "letters";
  if (/^#(notes|n-.+)$/.test(location.hash)) initial = "notes";
  if (/^#(scholars|s-.+)$/.test(location.hash)) initial = "scholars";
  if (/^#(memos|mn|mi|m-.+|mo-.+)$/.test(location.hash)) initial = "memos";
  setView(VIEWS.includes(initial) ? initial : "graph");
  renderAdmin();

  load().then((papers) => {
    state.papers = papers;
    buildControls(); renderStats(); render();
    $("#updated").textContent = `불러온 시각 ${new Date().toLocaleString("ko-KR")}`;
    SB.ready = true; SB.listeners.forEach(fn => fn(papers));
    const m = location.hash.match(/^#p(\d+)$/);
    if (m) { const p = papers.find(x => x._i === +m[1]); if (p) openDetail(p); }
  }).catch(() => {
    const msg = CFG.SETUP_NEEDED ? CFG.SETUP_MESSAGE : "논문 목록을 불러오지 못했어요. 시트가 링크 공유로 열려 있는지 확인해 주세요.";
    $("#status").textContent = msg;
    SB.loadError = msg; SB.listeners.forEach(fn => fn(null));
  });
})();
