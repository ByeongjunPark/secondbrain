// 논문 세컨브레인 설정
// SHEET_ID: 구글 시트 주소 /d/ 와 /edit 사이의 값
// SHEET_GID: 논문을 쌓는 탭의 번호 (첫 탭은 0)
// 시트가 "링크가 있는 모든 사용자 보기"로 공유되어 있어야 이 페이지가 읽을 수 있어요.
window.SECOND_BRAIN_CONFIG = {
  SHEET_ID: "1MsZNxtmnGinANATFxbN5xqUlxBFsIP_agub3S_FKfzs",
  SHEET_GID: "0",
  // 시트를 못 읽을 때 대신 읽을 파일 (저장소 안의 CSV). 비워 두면 쓰지 않아요.
  FALLBACK_CSV: "data/papers.csv",
  // 세컨브레인과 주고받는 편지를 쌓는 탭(「편지」)의 번호와, 시트를 못 읽을 때 대신 읽을 파일
  LETTERS_GID: "1045444628",
  LETTERS_FALLBACK_CSV: "data/letters.csv",
  // 체텔의 관점 사전(「관점」 탭: 관점마다 지금의 정의)과 편지별 관점 이력(「관점 이력」 탭)
  STANCES_GID: "1068464559",
  STANCES_FALLBACK_CSV: "data/stances.csv",
  STANCE_HISTORY_GID: "2115471096",
  STANCE_HISTORY_FALLBACK_CSV: "data/stance_history.csv",
  // 편지를 쓰는 세컨브레인의 이름. 루만이 메모 상자(Zettelkasten)를 대화 상대로 삼았던 데서 따옴
  LETTER_SENDER: "체텔",
  // 사이트에서 쓴 답장을 시트에 적는 Apps Script 웹앱 주소 (apps-script/reply.gs 를 배포해서 나온 /exec 주소)
  // 비워 두면 답장 칸이 잠겨 있어요.
  REPLY_ENDPOINT: "https://script.google.com/macros/s/AKfycbwqHIG5VvfgENH1mgi9X5WUx89XipDryVKQ_8rFgE2gasEezyKyTrlFbNeBpKqjYR5v/exec",
  // 연구방법 공부노트 탭(「방법 노트」)의 번호와, 시트를 못 읽을 때 대신 읽을 파일
  NOTES_GID: "2085216018",
  NOTES_FALLBACK_CSV: "data/notes.csv",
  // 학자 사전 탭(「학자 사전」)의 번호와, 시트를 못 읽을 때 대신 읽을 파일
  SCHOLARS_GID: "50400792",
  SCHOLARS_FALLBACK_CSV: "data/scholars.csv",
  // 키워드를 뜻이 같은 것끼리 대표 개념으로, 가까운 것끼리 개념 묶음으로 모은 표(「개념 묶음」 탭)
  CONCEPTS_GID: "1193129023",
  CONCEPTS_FALLBACK_CSV: "data/concepts.csv",
  // 지운 논문·학자를 옮겨 두는 탭(「휴지통」). 여기 있는 항목은 사이트에 보이지 않아요.
  TRASH_GID: "1497020109",
  // 사이트에서 올린 원문 PDF 기록(「원문 PDF」 탭). 파일은 Drive 비공개 폴더에 있고, 여기엔 어느 논문의 PDF인지만 적혀요.
  PDF_GID: "1135829737",
  // 병준이 직접 쓰는 루만식 메모상자: 메모(「메모상자」), 키워드 색인(「메모 색인」), 체텔이 다는 응답(「체텔의 메모 응답」)
  MEMOS_GID: "731505201",
  MEMO_INDEX_GID: "731505202",
  MEMO_RESP_GID: "731505203",
  TITLE: "체텔의 머릿속",
  // 위 SHEET_ID(박병준의 시트)를 읽어도 되는 주소. Fork한 사이트에서는 SHEET_ID를 내 것으로 바꾸면 이 검사를 건너뛰어요.
  OWNER_HOSTS: ["byeongjunpark.github.io", "localhost"],
  AXES: ["피드백 리터러시", "페이딩 설계", "학습자 주체성·SRL"]
};

// Fork한 사이트가 config.js를 바꾸지 않은 채 박병준의 시트와 예비 사본을 그대로 보여 주지 않게 막아요.
// SHEET_ID가 박병준의 시트인데 주소가 OWNER_HOSTS가 아니면, 데이터를 읽지 않고 설정 안내만 띄워요.
// 내 세컨브레인으로 쓰려면 SHEET_ID, 각 탭 번호(…_GID), REPLY_ENDPOINT를 내 값으로 바꾸고 data 폴더의 CSV를 비워 주세요.
(function (c) {
  var OWNER_SHEET_ID = "1MsZNxtmnGinANATFxbN5xqUlxBFsIP_agub3S_FKfzs";
  if (!c || c.SHEET_ID !== OWNER_SHEET_ID) return;
  if ((c.OWNER_HOSTS || []).indexOf(location.hostname) !== -1) return;
  ["SHEET_ID", "REPLY_ENDPOINT", "FALLBACK_CSV", "LETTERS_FALLBACK_CSV", "STANCES_FALLBACK_CSV", "STANCE_HISTORY_FALLBACK_CSV", "NOTES_FALLBACK_CSV", "SCHOLARS_FALLBACK_CSV", "CONCEPTS_FALLBACK_CSV"]
    .forEach(function (k) { c[k] = ""; });
  c.SETUP_NEEDED = true;
  c.SETUP_MESSAGE = "config.js에 내 시트 ID와 Apps Script 주소를 넣어 주세요. 지금은 체텔 원본의 설정 그대로라 데이터를 불러오지 않아요.";
  var box = document.createElement("div");
  box.setAttribute("role", "alert");
  box.style.cssText = "margin:12px auto;max-width:960px;padding:14px 18px;border:1px solid #45AF76;border-radius:12px;background:rgba(69,175,118,.12);color:#e8eaf0;line-height:1.6;font-size:15px";
  box.innerHTML = "<strong>설정이 필요해요.</strong> 이 사이트는 체텔(박병준의 세컨브레인)을 Fork한 사본이에요. " +
    "<code>config.js</code>의 <code>SHEET_ID</code>, 각 탭 번호(<code>…_GID</code>), <code>REPLY_ENDPOINT</code>를 내 시트와 내 Apps Script 주소로 바꾸고, <code>data</code> 폴더의 CSV를 비우면 내 세컨브레인이 열려요." +
    "<br><span style=\"color:#aeb6c6;font-size:13px\">© 2026 박병준(Byeongjun Park). 개인적인 비영리 이용만 허용하며, 자신의 강의 자료나 영리 목적으로는 쓸 수 없어요. 자세한 내용은 LICENSE를 보세요.</span>";
  var main = document.querySelector("main");
  if (main && main.parentNode) main.parentNode.insertBefore(box, main);
  else document.body.insertBefore(box, document.body.firstChild);
})(window.SECOND_BRAIN_CONFIG);
