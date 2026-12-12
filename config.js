// 논문 세컨브레인 설정
// SHEET_ID: 구글 시트 주소 /d/ 와 /edit 사이의 값
// SHEET_GID: 논문을 쌓는 탭의 번호 (첫 탭은 0)
// 시트가 "링크가 있는 모든 사용자 보기"로 공유되어 있어야 이 페이지가 읽을 수 있어요.
window.SECOND_BRAIN_CONFIG = {
  SHEET_ID: "1MsZNxtmnGinANATFxbN5xqUlxBFsIP_agub3S_FKfzs",
  SHEET_GID: "0",
  // 시트를 못 읽을 때 대신 읽을 파일 (저장소 안의 CSV). 비워 두면 쓰지 않아요.
  FALLBACK_CSV: "data/papers.csv",
  TITLE: "논문 세컨브레인",
  AXES: ["피드백 리터러시", "페이딩 설계", "학습자 주체성·SRL"]
};
