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

function doGet() {
  return out_({ ok: true, service: "chetel-reply" });
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
