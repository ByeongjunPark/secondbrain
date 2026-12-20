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
  TITLE: "체텔의 머릿속",
  AXES: ["피드백 리터러시", "페이딩 설계", "학습자 주체성·SRL"]
};
