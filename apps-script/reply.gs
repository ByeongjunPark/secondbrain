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

function doGet() {
  return out_({ ok: true, service: "chetel-reply" });
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
