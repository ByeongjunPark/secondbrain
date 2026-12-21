/**
 * 체텔에게 답장 쓰기 창구 (Google Apps Script 웹앱)
 *
 * 사이트의 편지 아래 답장 칸이 이 웹앱으로 답장을 보내면,
 * 시트 「편지」 탭에서 그 편지 줄의 F열(병준의 답장)과 G열(답장 날짜)에 적어요.
 *
 * 안전장치
 * - 스크립트 속성 REPLY_SECRET 에 둔 비밀 문구와 맞을 때만 적어요.
 * - 비밀 문구가 한 시간에 10번 틀리면 한 시간 동안 받지 않아요.
 * - 이미 답장이 있으면 덮어쓰지 않고, 날짜를 붙여 아래에 이어 적어요.
 * - 답장 한 번에 5,000자까지. 수식으로 읽히지 않게 글자로만 적어요.
 *
 * 지우기 (action: "delete")
 * - 같은 비밀 문구가 맞을 때만 논문(시트1)이나 학자(학자 사전) 한 줄을 지워요.
 * - 지운 줄은 버리지 않고 「휴지통」 탭에 통째로 옮겨 적어요. 사이트는 휴지통에 있는 항목을 보이지 않아요.
 * - 시트에 없고 저장소 파일에만 있는 항목도 휴지통에 적어서 사이트에서 숨겨요.
 *
 * 원문 PDF 올리기 (action: "upload")
 * - 같은 비밀 문구가 맞을 때만 받아요. 시트1에 있는 논문(DOI, 없으면 제목)의 PDF만 받아요.
 * - 파일은 선생님 Google Drive의 「Zettel」 폴더(PDF_FOLDER_ID)에 APA 참고문헌 꼴 이름으로 저장해요.
 *   공유 설정을 바꾸지 않아요. 폴더가 공유된 상태면 받지 않아요.
 * - tidyPdfFolder: Zettel 폴더에 직접 넣은 PDF도 논문을 찾아 APA 이름으로 바꾸고 「원문 PDF」 탭에 적어요.
 * - collectOaPdfs: 시트1 논문의 무료 공개 PDF(OpenAlex에 있는 것)를 받아 Zettel에 저장해요. 구독 논문은 받지 않아요.
 * - 50MB까지, 파일 앞머리가 %PDF- 인 것만 받아요. 8MB가 넘으면 사이트가 8MB씩 나눠 보내고 Drive 이어 올리기로 붙여요.
 * - 「원문 PDF」 탭에 한 줄(올린 날짜, DOI, 제목, 파일 ID, 크기, 상태 "대기")을 적어요.
 *   다음 날 아침 루틴이 이 줄을 보고 원문을 읽어 요약을 고친 뒤 상태를 "반영함"으로 바꿔요.
 * - 처음 한 번은 편집기에서 setupPdfFolder 를 실행해 Drive 권한을 승인해 주세요.
 */
const SHEET_ID = "1MsZNxtmnGinANATFxbN5xqUlxBFsIP_agub3S_FKfzs";
const TAB = "편지";
const COL_NO = 2;     // B 번호
const COL_REPLY = 6;  // F 병준의 답장
const COL_DATE = 7;   // G 답장 날짜
const MAX_LEN = 5000;
const MAX_FAILS = 10;

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const cache = CacheService.getScriptCache();
    const fails = Number(cache.get("fails") || 0);
    if (fails >= MAX_FAILS) return out_({ ok: false, error: "locked" });

    const secret = PropertiesService.getScriptProperties().getProperty("REPLY_SECRET");
    if (!secret) return out_({ ok: false, error: "no_secret" });
    if (typeof body.secret !== "string" || body.secret !== secret) {
      cache.put("fails", String(fails + 1), 3600);
      return out_({ ok: false, error: "secret" });
    }
    if (body.action === "check") return out_({ ok: true });
    if (body.action === "delete") return remove_(body);
    if (body.action === "upload") return upload_(body);
    if (body.action === "upload_start") return uploadStart_(body);
    if (body.action === "upload_chunk") return uploadChunk_(body);

    const no = String(body.no || "").trim();
    let text = typeof body.reply === "string" ? body.reply.replace(/\r\n?/g, "\n").trim() : "";
    if (!/^\d{1,5}$/.test(no)) return out_({ ok: false, error: "no" });
    if (!text) return out_({ ok: false, error: "empty" });
    if (text.length > MAX_LEN) return out_({ ok: false, error: "too_long" });

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(TAB);
      const last = sh.getLastRow();
      if (last < 2) return out_({ ok: false, error: "not_found" });
      const nos = sh.getRange(2, COL_NO, last - 1, 1).getDisplayValues().map(r => String(r[0]).trim());
      const idx = nos.lastIndexOf(no);
      if (idx < 0) return out_({ ok: false, error: "not_found" });
      const row = idx + 2;

      const tz = Session.getScriptTimeZone() || "Asia/Seoul";
      const today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
      const replyCell = sh.getRange(row, COL_REPLY);
      const dateCell = sh.getRange(row, COL_DATE);
      const before = String(replyCell.getDisplayValue() || "").trim();
      const merged = before ? before + "\n\n[" + today + " 덧붙임]\n" + text : text;
      if (merged.length > MAX_LEN * 4) return out_({ ok: false, error: "too_long" });

      replyCell.setNumberFormat("@").setValue(/^[=+\-@]/.test(merged) ? "'" + merged : merged);
      if (!before) dateCell.setNumberFormat("@").setValue(today);
      return out_({ ok: true, no: no, date: today, appended: !!before, reply: merged });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return out_({ ok: false, error: "server" });
  }
}

const TRASH = "휴지통";
const KINDS = {
  paper: { tab: "시트1", label: "논문", keyCol: 6, nameCol: 2 },    // F DOI, B 제목
  scholar: { tab: "학자 사전", label: "학자", keyCol: 2, nameCol: 3 } // B 학자 ID, C 이름
};
function normKey_(kind, v) {
  let s = String(v || "").normalize("NFC").trim();
  if (kind === "paper") s = s.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "");
  return s.toLowerCase();
}
function safe_(v) { const s = String(v == null ? "" : v); return /^[=+\-@]/.test(s) ? "'" + s : s; }

function remove_(body) {
  const kind = String(body.kind || "");
  const cfg = KINDS[kind];
  if (!cfg) return out_({ ok: false, error: "kind" });
  const key = normKey_(kind, body.key);
  if (!key || key.length > 400) return out_({ ok: false, error: "key" });
  const byTitle = kind === "paper" && key.indexOf("t:") === 0;

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const sh = ss.getSheetByName(cfg.tab);
    let row = -1, rec = {}, name = String(body.name || "").slice(0, 300);
    if (sh && sh.getLastRow() >= 2) {
      const last = sh.getLastRow(), lastCol = sh.getLastColumn();
      const head = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
      const col = byTitle ? cfg.nameCol : cfg.keyCol;
      const want = byTitle ? key.slice(2) : key;
      const vals = sh.getRange(2, col, last - 1, 1).getDisplayValues().map(r => normKey_(byTitle ? "" : kind, r[0]));
      const idx = vals.indexOf(want);
      if (idx >= 0) {
        row = idx + 2;
        const cells = sh.getRange(row, 1, 1, lastCol).getDisplayValues()[0];
        head.forEach((h, j) => { if (h && cells[j]) rec[h] = cells[j]; });
        name = cells[cfg.nameCol - 1] || name;
      }
    }
    let tr = ss.getSheetByName(TRASH);
    if (!tr) { tr = ss.insertSheet(TRASH); tr.appendRow(["삭제 날짜", "종류", "키", "이름·제목", "원래 탭", "원래 줄"]); }
    const tz = Session.getScriptTimeZone() || "Asia/Seoul";
    const today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
    const line = [today, cfg.label, key, name, row > 0 ? cfg.tab : "(저장소 파일에만 있음)", row > 0 ? JSON.stringify(rec) : ""];
    const at = tr.getLastRow() + 1;
    tr.getRange(at, 1, 1, line.length).setNumberFormat("@").setValues([line.map(safe_)]);
    if (row > 0) sh.deleteRow(row);
    return out_({ ok: true, kind: kind, key: key, removedFromSheet: row > 0 });
  } finally {
    lock.releaseLock();
  }
}

const PDF_TAB = "원문 PDF";
const PDF_HEAD = ["올린 날짜", "DOI", "제목", "파일 ID", "크기(KB)", "상태", "반영 날짜", "메모"];
// 원문 PDF를 모으는 폴더: 선생님 Drive의 「Zettel」 폴더(2026-12-20 지정). 비공개로 두세요.
const PDF_FOLDER_ID = "14sIpq5BNt1p5CWDtZBxsY2T5LR64_w2D";
const PDF_MAX = 50 * 1024 * 1024;        // 조각으로 나눠 올릴 때 한 파일 최대 50MB
const PDF_SINGLE_MAX = 12 * 1024 * 1024; // 한 번에 보내는 작은 파일 최대(사이트는 8MB까지 한 번에 보내요)
const PDF_CHUNK = 8 * 1024 * 1024;       // 조각 크기. Drive 이어 올리기 규칙상 256KB의 배수여야 해요.

// 처음 한 번 편집기에서 실행해요. Drive 권한 승인 창이 뜨고, 폴더 공유 상태를 로그에 남겨요.
function setupPdfFolder() {
  const f = pdfFolder_();
  Logger.log("폴더: " + f.getName() + " / 공유 상태: " + f.getSharingAccess() + " (PRIVATE 이어야 해요)");
}

function pdfFolder_() {
  return DriveApp.getFolderById(PDF_FOLDER_ID);
}

// 시트1의 한 줄로 APA 7판 참고문헌 꼴의 파일 이름을 만들어요: 저자 (연도). 제목. 저널.pdf
// Drive는 긴 이름도 끝까지 저장하지만, 컴퓨터로 내려받거나 동기화하면 맥·윈도우·리눅스가
// 파일 이름을 255바이트(한글은 한 글자 3바이트)까지만 받아요. 그래서 240바이트를 넘으면
// 1) 저자를 첫 저자 + "외"(국문)/"et al."(영문)로 줄이고, 2) 그래도 길면 제목 끝을 "…"로 줄여요. 연도와 저널은 늘 남겨요.
const NAME_MAX_BYTES = 240;
function utf8Len_(s) { return Utilities.newBlob(s).getBytes().length; }
function apaName_(row) {
  const clean = (s) => String(s || "").replace(/[\/\\]/g, "-").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  const authors = clean(row.authors).replace(/[,;\s]+$/, "");
  const year = clean(row.year).replace(/\.0$/, "") || "n.d.";
  let title = clean(row.title).replace(/[.\s]+$/, "");
  const journal = clean(row.journal).replace(/[.\s]+$/, "");
  const build = (a, t) => (a ? a + " " : "") + "(" + year + "). " + t + (journal ? (/[?!…]$/.test(t) ? " " : ". ") + journal : "") + ".pdf";
  let name = build(authors, title);
  if (utf8Len_(name) <= NAME_MAX_BYTES) return name;
  // 첫 저자만 남기기
  const korean = /[가-힣]/.test(authors);
  const first = korean ? authors.split(/\s*[,;]\s*/)[0] : (authors.match(/^[^,;]+,\s*(?:[A-Z][^,;&]*?\.)+/) || [authors.split(/\s*;\s*/)[0]])[0].trim();
  const shortA = first && first !== authors ? (korean ? first + " 외" : /\.$/.test(first) ? first + ", et al." : first + " et al.") : authors;
  name = build(shortA, title);
  // 그래도 길면 제목 끝 낱말부터 줄여요.
  const words = title.split(" ");
  while (utf8Len_(name) > NAME_MAX_BYTES && words.length > 3) {
    words.pop();
    name = build(shortA, words.join(" ").replace(/[\s,:;.\-–—]+$/, "") + "…");
  }
  let t = words.join(" ");
  while (utf8Len_(name) > NAME_MAX_BYTES && t.length > 5) { t = t.slice(0, -1); name = build(shortA, t + "…"); }
  return name;
}

// 시트1 전체를 읽어 DOI·제목으로 찾을 수 있게 해요.
function papers_(ss) {
  const sh = ss.getSheetByName(KINDS.paper.tab);
  const last = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (last < 2) return [];
  const head = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(h => String(h).trim());
  const col = (n) => head.indexOf(n);
  const c = { title: col("제목"), authors: col("저자"), journal: col("저널"), year: col("연도"), doi: col("DOI") };
  return sh.getRange(2, 1, last - 1, lastCol).getDisplayValues().map(r => ({
    title: r[c.title] || "", authors: c.authors >= 0 ? r[c.authors] : "", journal: c.journal >= 0 ? r[c.journal] : "",
    year: c.year >= 0 ? r[c.year] : "", doi: normKey_("paper", r[c.doi]),
    titleKey: String(r[c.title] || "").normalize("NFC").trim().toLowerCase()
  })).filter(p => p.title);
}
const squash_ = (s) => String(s || "").normalize("NFC").toLowerCase().replace(/[^0-9a-z가-힣]+/g, "");

// 이름 없는 PDF가 어느 논문인지 파일 이름으로 짐작해요. 확실할 때만 짝지어요.
function matchByName_(fileName, papers) {
  const f = squash_(fileName.replace(/\.pdf$/i, ""));
  if (!f) return null;
  const hits = papers.filter(p => {
    if (p.doi) {
      const suffix = squash_(p.doi.split("/").slice(1).join("/"));
      if (suffix.length >= 6 && f.indexOf(suffix) >= 0) return true;
    }
    const t = squash_(p.title);
    if (t.length >= 12 && f.indexOf(t.slice(0, Math.min(t.length, 40))) >= 0) return true;
    if (squash_(apaName_(p).replace(/\.pdf$/, "")) === f) return true;
    // 국내 논문: 앞 두 저자의 이름이 모두 파일 이름에 있으면(예: 03.김준서,권혜성,임철일.pdf)
    const names = String(p.authors || "").split(/[,;&]/).map(x => x.trim()).filter(x => /^[가-힣]{2,4}$/.test(x));
    if (names.length >= 2 && f.indexOf(squash_(names[0])) >= 0 && f.indexOf(squash_(names[1])) >= 0) return true;
    return false;
  });
  return hits.length === 1 ? hits[0] : null;
}

function pdfTab_(ss) {
  let tab = ss.getSheetByName(PDF_TAB);
  if (!tab) { tab = ss.insertSheet(PDF_TAB); tab.appendRow(PDF_HEAD); }
  return tab;
}
function today_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "Asia/Seoul", "yyyy-MM-dd");
}
// 같은 폴더에 같은 이름이 있으면 " (2)"를 붙여요.
function uniqueName_(folder, name, selfId) {
  let n = name, i = 2;
  while (true) {
    const it = folder.getFilesByName(n);
    let clash = false;
    while (it.hasNext()) { if (it.next().getId() !== selfId) { clash = true; break; } }
    if (!clash) return n;
    n = name.replace(/\.pdf$/, "") + " (" + (i++) + ").pdf";
  }
}

function upload_(body) {
  const doi = normKey_("paper", body.doi);
  const title = String(body.title || "").normalize("NFC").trim();
  if ((!doi && !title) || doi.length > 400 || title.length > 600) return out_({ ok: false, error: "key" });
  const b64 = typeof body.data === "string" ? body.data.replace(/^data:[^,]*,/, "") : "";
  if (!b64) return out_({ ok: false, error: "empty" });
  if (b64.length > Math.ceil(PDF_SINGLE_MAX / 3) * 4 + 16) return out_({ ok: false, error: "too_big" });
  let bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (_) { return out_({ ok: false, error: "not_pdf" }); }
  if (bytes.length > PDF_SINGLE_MAX) return out_({ ok: false, error: "too_big" });
  const head = bytes.slice(0, 5).map(b => String.fromCharCode(b & 0xff)).join("");
  if (head !== "%PDF-") return out_({ ok: false, error: "not_pdf" });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const papers = papers_(ss);
    let paper = doi ? papers.find(p => p.doi === doi) : null;
    if (!paper && title) paper = papers.find(p => p.titleKey === title.toLowerCase());
    if (!paper) return out_({ ok: false, error: "not_found" });

    const folder = pdfFolder_();
    if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) return out_({ ok: false, error: "folder_shared" });
    const file = folder.createFile(Utilities.newBlob(bytes, "application/pdf", uniqueName_(folder, apaName_(paper), "")));
    if (file.getSharingAccess() !== DriveApp.Access.PRIVATE) {
      file.setTrashed(true);
      return out_({ ok: false, error: "folder_shared" });
    }
    const today = today_();
    const tab = pdfTab_(ss);
    const line = [today, paper.doi, paper.title, file.getId(), String(Math.round(bytes.length / 1024)), "대기", "", ""];
    tab.getRange(tab.getLastRow() + 1, 1, 1, line.length).setNumberFormat("@").setValues([line.map(safe_)]);
    return out_({ ok: true, date: today, doi: paper.doi, kb: Math.round(bytes.length / 1024) });
  } finally {
    lock.releaseLock();
  }
}

// ---------- 큰 PDF 나눠 올리기 (8MB 넘는 파일, 50MB까지) ----------
// Apps Script 웹앱은 요청 하나가 너무 크면 받지 못해요. 그래서 사이트가 8MB씩 잘라 보내고,
// 이 스크립트는 Drive의 이어 올리기(resumable upload)로 조각을 차례로 붙여요. 파일 전체를 한꺼번에 메모리에 올리지 않아요.
// 1) upload_start: 논문을 확인하고 Drive 이어 올리기 주소를 받아 캐시에 둬요(6시간).
// 2) upload_chunk: 조각을 순서대로 받아 Drive에 붙여요. 첫 조각 앞머리가 %PDF- 가 아니면 멈춰요.
//    마지막 조각이 붙으면 공유 상태를 확인하고 「원문 PDF」 탭에 "대기"로 적어요.
function findPaper_(ss, body) {
  const doi = normKey_("paper", body.doi);
  const title = String(body.title || "").normalize("NFC").trim();
  if ((!doi && !title) || doi.length > 400 || title.length > 600) return null;
  const papers = papers_(ss);
  let paper = doi ? papers.find(p => p.doi === doi) : null;
  if (!paper && title) paper = papers.find(p => p.titleKey === title.toLowerCase());
  return paper || null;
}

function uploadStart_(body) {
  const size = Number(body.size);
  if (!(size > 0)) return out_({ ok: false, error: "empty" });
  if (size > PDF_MAX) return out_({ ok: false, error: "too_big" });
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const paper = findPaper_(ss, body);
  if (!paper) return out_({ ok: false, error: "not_found" });
  const folder = pdfFolder_();
  if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) return out_({ ok: false, error: "folder_shared" });
  const name = uniqueName_(folder, apaName_(paper), "");
  const res = UrlFetchApp.fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true", {
    method: "post", contentType: "application/json; charset=UTF-8", muteHttpExceptions: true,
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken(), "X-Upload-Content-Type": "application/pdf", "X-Upload-Content-Length": String(size) },
    payload: JSON.stringify({ name: name, parents: [PDF_FOLDER_ID], mimeType: "application/pdf" })
  });
  const hs = res.getAllHeaders();
  const uri = hs.Location || hs.location;
  if (res.getResponseCode() !== 200 || !uri) return out_({ ok: false, error: "server" });
  const id = Utilities.getUuid();
  CacheService.getScriptCache().put("up:" + id, JSON.stringify({ uri: uri, size: size, got: 0, doi: paper.doi, title: paper.title }), 21600);
  return out_({ ok: true, id: id, chunk: PDF_CHUNK });
}

function uploadChunk_(body) {
  const cache = CacheService.getScriptCache();
  const key = "up:" + String(body.id || "");
  const raw = cache.get(key);
  if (!raw) return out_({ ok: false, error: "expired" });
  const st = JSON.parse(raw);
  const offset = Number(body.offset);
  if (offset !== st.got) return out_({ ok: false, error: "order", got: st.got });
  const b64 = typeof body.data === "string" ? body.data.replace(/^data:[^,]*,/, "") : "";
  if (!b64 || b64.length > Math.ceil(PDF_CHUNK / 3) * 4 + 16) return out_({ ok: false, error: "too_big" });
  let bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (_) { return out_({ ok: false, error: "not_pdf" }); }
  const last = offset + bytes.length >= st.size;
  if (!last && bytes.length % (256 * 1024) !== 0) return out_({ ok: false, error: "server" });
  if (offset + bytes.length > st.size) return out_({ ok: false, error: "too_big" });
  if (offset === 0 && bytes.slice(0, 5).map(b => String.fromCharCode(b & 0xff)).join("") !== "%PDF-") {
    UrlFetchApp.fetch(st.uri, { method: "delete", muteHttpExceptions: true, headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() } });
    cache.remove(key);
    return out_({ ok: false, error: "not_pdf" });
  }
  const res = UrlFetchApp.fetch(st.uri, {
    method: "put", muteHttpExceptions: true, contentType: "application/pdf", payload: bytes,
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken(), "Content-Range": "bytes " + offset + "-" + (offset + bytes.length - 1) + "/" + st.size }
  });
  const code = res.getResponseCode();
  if (code === 308) {
    const hs = res.getAllHeaders();
    const range = String(hs.Range || hs.range || "");
    const m = range.match(/bytes=0-(\d+)/);
    st.got = m ? Number(m[1]) + 1 : 0;
    cache.put(key, JSON.stringify(st), 21600);
    return out_({ ok: true, done: false, got: st.got });
  }
  if (code !== 200 && code !== 201) return out_({ ok: false, error: "server" });
  cache.remove(key);
  const fileId = JSON.parse(res.getContentText()).id;
  const file = DriveApp.getFileById(fileId);
  if (file.getSharingAccess() !== DriveApp.Access.PRIVATE) { file.setTrashed(true); return out_({ ok: false, error: "folder_shared" }); }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const today = today_();
    const tab = pdfTab_(SpreadsheetApp.openById(SHEET_ID));
    const line = [today, st.doi, st.title, fileId, String(Math.round(st.size / 1024)), "대기", "", ""];
    tab.getRange(tab.getLastRow() + 1, 1, 1, line.length).setNumberFormat("@").setValues([line.map(safe_)]);
    return out_({ ok: true, done: true, date: today, doi: st.doi, kb: Math.round(st.size / 1024) });
  } finally {
    lock.releaseLock();
  }
}

// 「Zettel」 폴더 정리. 편집기에서 한 번 실행하고, 원하면 installTidyTrigger 로 한 시간마다 돌게 해요.
// 1) 「원문 PDF」 탭에 적힌 파일이 다른 폴더(예전 「체텔 원문 PDF」)에 있으면 Zettel로 옮겨요.
// 2) 탭에 DOI가 적힌 파일은 이름을 APA 꼴로 맞춰요.
// 3) 선생님이 Zettel에 직접 넣은 PDF 가운데 탭에 없는 것은, 파일 이름으로 논문을 찾아 APA 이름으로 바꾸고 탭에 적어요.
//    원문을 아직 다 읽지 않은 논문이면 상태 "대기"(다음 날 아침 루틴이 원문으로 다시 씀), 이미 원문이면 "보관".
//    파일 이름만으로 못 찾으면 상태 "논문 확인 필요"로 적어 두고, 아침 루틴이 PDF 첫 장을 읽어 DOI를 채워요.
function tidyPdfFolder() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const folder = pdfFolder_();
    const papers = papers_(ss);
    const readCol = (() => {
      const sh = ss.getSheetByName(KINDS.paper.tab);
      const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
      const iV = head.indexOf("읽은 범위"), iF = head.indexOf("DOI");
      const m = {};
      if (iV >= 0 && sh.getLastRow() >= 2) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues()
        .forEach(r => { m[normKey_("paper", r[iF])] = String(r[iV] || ""); });
      return m;
    })();
    const tab = pdfTab_(ss);
    const n = Math.max(tab.getLastRow() - 1, 0);
    const rows = n ? tab.getRange(2, 1, n, PDF_HEAD.length).getDisplayValues() : [];
    const known = {};
    let moved = 0, renamed = 0, added = 0, unknown = 0;

    rows.forEach((r, i) => {
      const id = String(r[3] || "").trim(); if (!id) return;
      known[id] = true;
      let file; try { file = DriveApp.getFileById(id); } catch (_) { return; }
      if (file.isTrashed()) return;
      const parents = file.getParents();
      let inZettel = false; while (parents.hasNext()) if (parents.next().getId() === PDF_FOLDER_ID) inZettel = true;
      if (!inZettel) { file.moveTo(folder); moved++; }
      const doi = normKey_("paper", r[1]);
      const paper = doi ? papers.find(p => p.doi === doi) : papers.find(p => p.titleKey === String(r[2] || "").normalize("NFC").trim().toLowerCase());
      if (paper) {
        const want = apaName_(paper);
        if (file.getName() !== want && file.getName().replace(/ \(\d+\)\.pdf$/, ".pdf") !== want) { file.setName(uniqueName_(folder, want, id)); renamed++; }
      }
    });

    const today = today_();
    const it = folder.getFilesByType("application/pdf");
    const fresh = [];
    while (it.hasNext()) {
      const file = it.next();
      if (known[file.getId()]) continue;
      const paper = matchByName_(file.getName(), papers);
      if (paper) {
        file.setName(uniqueName_(folder, apaName_(paper), file.getId()));
        const done = /원문/.test(readCol[paper.doi] || "") && !/일부/.test(readCol[paper.doi] || "");
        fresh.push([today, paper.doi, paper.title, file.getId(), String(Math.round(file.getSize() / 1024)), done ? "보관" : "대기", "", "Zettel 폴더에 직접 넣은 파일"]);
        added++;
      } else {
        fresh.push([today, "", "", file.getId(), String(Math.round(file.getSize() / 1024)), "논문 확인 필요", "", "원래 파일 이름: " + file.getName()]);
        unknown++;
      }
    }
    if (fresh.length) tab.getRange(tab.getLastRow() + 1, 1, fresh.length, PDF_HEAD.length).setNumberFormat("@").setValues(fresh.map(l => l.map(safe_)));
    Logger.log("옮김 " + moved + ", 이름 바꿈 " + renamed + ", 새로 적음 " + added + ", 논문 확인 필요 " + unknown);
    return { moved, renamed, added, unknown };
  } finally {
    lock.releaseLock();
  }
}

// 무료 공개 PDF 모으기. 시트1의 논문마다 OpenAlex에서 무료 공개본(오픈 액세스) PDF 주소를 찾아,
// 받을 수 있으면 Zettel 폴더에 APA 이름으로 저장하고 「원문 PDF」 탭에 적어요.
// - 구독 논문이나 로그인·특정 페이지를 거쳐야만 받히는 PDF는 받지 않아요(그런 건 선생님이 올려 주세요).
// - 이미 탭에 있는 논문은 건너뛰어요. 못 받은 논문은 7일 뒤에 다시 시도해요(새 공개본이 생길 수 있어서).
// - 못 받은 논문은 「PDF 못 받음」 탭에 이유와 함께 적어요: "무료 공개본 없음" 또는 "공개본은 있는데 내려받기 막힘".
//   나중에 받거나 선생님이 올리면 그 줄은 지워요.
// - 원문을 아직 다 읽지 않은 논문이면 상태 "대기"(아침 루틴이 원문으로 다시 씀), 이미 원문이면 "보관".
// - Apps Script는 한 번 실행에 6분까지만 돌 수 있어요. 그래서 4분 30초 동안 받을 수 있는 만큼 받고,
//   남은 논문이 있으면 1분 뒤에 collectOaPdfsMore 로 이어서 받아요. 끝날 때까지 저절로 되풀이해요.
const OA_PER_RUN = 200;
const OA_TIME_MS = 270e3;
const OA_RETRY_DAYS = 7;
function collectOaPdfs() {
  const started = Date.now();
  const props = PropertiesService.getScriptProperties();
  let tried = {};
  try { tried = JSON.parse(props.getProperty("OA_TRIED") || "{}"); } catch (_) { tried = {}; }
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const papers = papers_(ss);
  const sh = ss.getSheetByName(KINDS.paper.tab);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0];
  const iV = head.indexOf("읽은 범위"), iF = head.indexOf("DOI");
  const readOf = {};
  if (sh.getLastRow() >= 2) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues()
    .forEach(r => { readOf[normKey_("paper", r[iF])] = iV >= 0 ? String(r[iV] || "") : ""; });
  const tab = pdfTab_(ss);
  const n = Math.max(tab.getLastRow() - 1, 0);
  const have = {};
  (n ? tab.getRange(2, 1, n, PDF_HEAD.length).getDisplayValues() : []).forEach(r => { const d = normKey_("paper", r[1]); if (d) have[d] = true; });
  // 「PDF 못 받음」 탭: 못 받은 논문과 이유. 처음 만들 때는 예전 시도 기록을 무시하고 전부 다시 확인해요.
  const firstFail = !ss.getSheetByName(FAIL_TAB);
  if (firstFail) tried = {};
  const failTab = failTab_(ss);
  const fails = {};
  const fn = Math.max(failTab.getLastRow() - 1, 0);
  (fn ? failTab.getRange(2, 1, fn, FAIL_HEAD.length).getDisplayValues() : []).forEach(r => { const d = normKey_("paper", r[1]); if (d) fails[d] = r; });
  const now = Date.now(), folder = pdfFolder_();
  const nextTry = Utilities.formatDate(new Date(now + OA_RETRY_DAYS * 864e5), "Asia/Seoul", "yyyy-MM-dd");
  const failRow = (p, why, where) => { fails[p.doi] = [today_(), p.doi, p.title, why, where, nextTry]; };
  if (folder.getSharingAccess() !== DriveApp.Access.PRIVATE) { Logger.log("Zettel 폴더가 공유되어 있어 받지 않았어요."); return { saved: 0 }; }
  let saved = 0, none = 0, failed = 0, checked = 0, more = false;
  const lines = [];
  for (const p of papers) {
    if (!p.doi || have[p.doi]) continue;
    if (tried[p.doi] && now - tried[p.doi] < OA_RETRY_DAYS * 864e5) continue;
    if (saved >= OA_PER_RUN || Date.now() - started > OA_TIME_MS) { more = true; break; }
    checked++;
    tried[p.doi] = now;
    const urls = oaPdfUrls_(p.doi);
    if (!urls.length) { none++; failRow(p, "무료 공개본 없음", ""); continue; }
    let got = null;
    for (const u of urls) { got = fetchPdf_(u); if (got) { got.url = u; break; } }
    if (!got) { failed++; failRow(p, "공개본은 있는데 내려받기 막힘", urls.join(" ")); continue; }
    const file = folder.createFile(got.blob.setName(uniqueName_(folder, apaName_(p), "")));
    if (file.getSharingAccess() !== DriveApp.Access.PRIVATE) { file.setTrashed(true); continue; }
    const rv = readOf[p.doi] || "";
    const done = /원문/.test(rv) && !/일부/.test(rv);
    let host = ""; try { host = got.url.match(/^https?:\/\/([^\/]+)/i)[1]; } catch (_) {}
    lines.push([today_(), p.doi, p.title, file.getId(), String(Math.round(got.size / 1024)), done ? "보관" : "대기", "", "체텔이 받은 무료 공개본" + (host ? " (" + host + ")" : "")]);
    have[p.doi] = true;
    delete tried[p.doi];
    delete fails[p.doi];
    saved++;
  }
  if (lines.length) {
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try { tab.getRange(tab.getLastRow() + 1, 1, lines.length, PDF_HEAD.length).setNumberFormat("@").setValues(lines.map(l => l.map(safe_))); }
    finally { lock.releaseLock(); }
  }
  // 못 받음 탭을 새로 써요. 그사이 PDF가 들어온 논문(선생님이 올린 것 포함)은 빼요.
  Object.keys(fails).forEach(d => { if (have[d]) delete fails[d]; });
  const failRows = Object.values(fails).sort((a, b) => String(a[3]).localeCompare(String(b[3])) || String(a[2]).localeCompare(String(b[2])));
  if (fn) failTab.getRange(2, 1, fn, FAIL_HEAD.length).clearContent();
  if (failRows.length) failTab.getRange(2, 1, failRows.length, FAIL_HEAD.length).setNumberFormat("@").setValues(failRows.map(l => l.map(safe_)));
  // 오래된 기록은 지워서 속성 크기를 작게 둬요.
  Object.keys(tried).forEach(d => { if (now - tried[d] > 60 * 864e5) delete tried[d]; });
  props.setProperty("OA_TRIED", JSON.stringify(tried));
  if (more) ScriptApp.newTrigger("collectOaPdfsMore").timeBased().after(60e3).create();
  Logger.log("살펴봄 " + checked + ", 저장 " + saved + ", 무료 공개본 없음 " + none + ", 받기 실패 " + failed + (more ? " / 남은 논문은 1분 뒤 이어서 받아요" : " / 다 살펴봤어요"));
  return { checked, saved, none, failed, more };
}

// 이어 받기용. 한 번 쓴 이어 받기 예약은 지우고 다시 모아요.
function collectOaPdfsMore() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === "collectOaPdfsMore").forEach(t => ScriptApp.deleteTrigger(t));
  return collectOaPdfs();
}

const FAIL_TAB = "PDF 못 받음";
const FAIL_HEAD = ["확인 날짜", "DOI", "제목", "이유", "공개본 주소", "다음 시도"];
function failTab_(ss) {
  let t = ss.getSheetByName(FAIL_TAB);
  if (!t) { t = ss.insertSheet(FAIL_TAB); t.getRange(1, 1, 1, FAIL_HEAD.length).setValues([FAIL_HEAD]); t.setFrozenRows(1); }
  return t;
}

// OpenAlex에서 그 DOI의 무료 공개 PDF 주소들을 찾아요. 가장 좋은 공개본을 먼저 둬요.
function oaPdfUrls_(doi) {
  try {
    const res = UrlFetchApp.fetch("https://api.openalex.org/works/doi:" + encodeURIComponent(doi) + "?select=open_access,best_oa_location,locations",
      { muteHttpExceptions: true, headers: { Accept: "application/json" } });
    if (res.getResponseCode() !== 200) return [];
    const w = JSON.parse(res.getContentText());
    const urls = [];
    const add = (loc) => { if (loc && loc.is_oa && loc.pdf_url && /^https:\/\//i.test(loc.pdf_url) && !urls.includes(loc.pdf_url)) urls.push(loc.pdf_url); };
    add(w.best_oa_location);
    (w.locations || []).forEach(add);
    return urls.slice(0, 3);
  } catch (_) { return []; }
}

// 주소에서 PDF를 받아요. 앞머리가 %PDF- 이고 50MB 이하일 때만 받아요(로그인 페이지나 안내 페이지는 버려요).
function fetchPdf_(url) {
  try {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: { Accept: "application/pdf" } });
    if (res.getResponseCode() !== 200) return null;
    const blob = res.getBlob();
    const bytes = blob.getBytes();
    if (bytes.length < 1024 || bytes.length > 50 * 1024 * 1024) return null;
    const headStr = bytes.slice(0, 5).map(b => String.fromCharCode(b & 0xff)).join("");
    if (headStr !== "%PDF-") return null;
    blob.setContentType("application/pdf");
    return { blob, size: bytes.length };
  } catch (_) { return null; }
}

// 자동 실행을 걸어요. 한 번만 실행하면 돼요(두 번 실행해도 하나씩만 남겨요).
// - tidyPdfFolder: 한 시간마다 Zettel 폴더 정리
// - collectOaPdfs: 매일 새벽 6~7시에 무료 공개 PDF 모으기(아침 8시 넘어 도는 체텔 루틴보다 먼저)
function installTidyTrigger() {
  ScriptApp.getProjectTriggers().filter(t => ["tidyPdfFolder", "collectOaPdfs"].includes(t.getHandlerFunction())).forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("tidyPdfFolder").timeBased().everyHours(1).create();
  ScriptApp.newTrigger("collectOaPdfs").timeBased().everyDays(1).atHour(6).inTimezone("Asia/Seoul").create();
  Logger.log("한 시간마다 Zettel 폴더를 정리하고, 매일 새벽 무료 공개 PDF를 모아요.");
}

function doGet() {
  return out_({ ok: true, service: "chetel-reply" });
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
