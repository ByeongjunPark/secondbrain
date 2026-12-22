// 사용법 알아보기: 처음 온 사람을 위한 단계별 안내
// 화면의 실제 요소를 밝게 비추고 말풍선으로 한 단계씩 설명해요. 외부 라이브러리 없이 이 파일만으로 돌아가요.
// 처음 방문하면 한 번만 권하고(sb-tour-seen), 그다음부터는 머리말의 「사용법 알아보기」 버튼으로 다시 볼 수 있어요.
(function () {
  "use strict";
  const SB = window.SB || {};
  const SEEN = "sb-tour-seen";
  const $ = (s) => document.querySelector(s);
  const esc = SB.esc || ((s) => String(s));
  const ls = {
    get: (k) => { try { return localStorage.getItem(k) || ""; } catch (_) { return ""; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} }
  };

  // 중심 줄거리: 체텔이 읽고 이은 것 위에서, 선생님의 메모가 연구 주제로 자라는 흐름
  const STEPS = [
    { t: "체텔의 머릿속에 오신 걸 환영해요", d: "체텔이 매일 아침 읽은 교육공학 논문을 쌓고 잇는 곳이에요. 그 위에서 내 메모를 연구 주제로 키워요. 2분이면 한 바퀴 돌아요." },
    { sel: "#stats", t: "지금까지 쌓인 것", d: "읽은 논문, 생각의 갈래(이론 계열), 개념 묶음, 거슬러 간 뿌리(본류 논문) 수예요. 매일 아침 늘어나요." },
    { sel: ".views", t: "여섯 개의 방", d: "앞의 다섯은 체텔이 읽고 정리한 것이고, 마지막 초록 탭 「병준의 메모상자」는 내가 직접 쓰는 곳이에요." },
    { view: "graph", sel: "#graph-stage", t: "체텔의 연결망", d: "큰 빛나는 점은 갈래, 채운 점은 논문, 빈 고리는 개념 묶음이에요.\n① 점을 누르면 옆(휴대폰에선 아래) 패널에 내용이 나와요.\n② 끌어서 옮기고, 휠이나 두 손가락으로 확대해요." },
    { view: "graph", sel: ".g-toolbar", t: "찾기와 보기 바꾸기", d: "① 개념이나 논문 이름으로 찾아요.\n② 「개념만」은 개념끼리의 관계만, 「뿌리 따라가기」는 인용 사슬만 보여요.\n③ 최신·본류, 국내·해외로 걸러요." },
    { view: "graph", sel: "#g-panel", t: "연결망 읽기: 연구 주제의 빈자리", d: "중심 개념, 갈래를 잇는 다리 개념, 아직 이어지지 않은 빈 다리를 알려 줘요. 빈 다리는 연구 주제 후보예요." },
    { view: "list", sel: ".controls", t: "체텔이 읽은 것", d: "① 제목·저자·내용으로 찾아요.\n② 「선생님의 세 축」을 고르면 내 연구와 닿는 논문만 남아요.\n③ 「읽은 범위」로 원문을 다 읽은 논문만 볼 수 있어요." },
    { view: "list", sel: "#list .card", t: "논문 카드", d: "카드를 누르면 상세가 열려요.\n① 연구 목적부터 시사점, 「결과 한눈에」 표까지 있어요.\n② 밑줄 친 용어는 공부노트로, 저자 이름은 학자 사전으로 가요.\n③ 아래쪽 「이 논문으로 문헌 메모 쓰기」로 메모상자에 바로 옮겨요." },
    { view: "notes", sel: "#view-notes .lt-side", t: "체텔의 공부노트", d: "논문에 나온 연구방법을 계산 방법과 쓰는 상황까지 풀어 둔 노트예요. 이름이나 같은 말로 찾아요." },
    { view: "scholars", sel: "#view-scholars .lt-side", t: "체텔의 학자 사전", d: "교수급 저자만 모았어요. 소속, 연구 분야, 체텔이 읽은 그 사람의 논문이 보여요." },
    { view: "letters", sel: "#view-letters .lt-side", t: "체텔과의 서신", d: "체텔과 이론을 두고 주고받는 편지예요. 편지 아래 답장 칸에 답하면 다음 날 아침 체텔이 다시 답해요." },
    { view: "letters", sel: '[data-lview="mind"]', t: "생각의 궤적", d: "체텔의 관점이 편지마다 어떻게 바뀌었는지, 확신도와 그 근거를 따라가요." },
    { view: "memos", sel: "#tab-memos", t: "이제 내 차례: 병준의 메모상자", d: "여기서부터는 내가 쓰는 손이에요. 루만처럼 메모를 쌓아 연구 주제로 키워요." },
    { view: "memos", home: true, sel: ".mz-flow", t: "메모가 연구 주제가 되는 흐름", d: "① 쓰기: 걸린 생각 하나를 내 말로.\n② 이어 쓰기: 가지를 치며 생각을 밀고 나가요.\n③ 체텔이 흔들기: 다음 날 먼 연결, 긴장, 질문이 달려요.\n④ 허브에 모으기: 연구 질문 아래 개요로 펼쳐요." },
    { view: "memos", sel: "#mz-new", t: "새 메모 쓰기", d: "① 어디에 이어 쓸지 골라요(허브나 내 메모).\n② 한 줄 요지와 메모를 써요. 요약 말고, 내 생각과 부딪히는 곳을.\n③ 「상자에 꽂기」를 누르면 번호(1a, 1a1…)가 저절로 붙어요." },
    { view: "memos", home: true, sel: ".mz-hubs", t: "연구 허브", d: "연구 질문 하나에 허브 하나예요.\n① 허브를 열어 「이 질문 아래에 쓰기」로 그 질문 아래 메모를 쌓아요.\n② 「개요 펼치기」로 글의 차례를 보고, 「글 뼈대로 복사」로 참고문헌까지 가져가요." },
    { view: "memos", sel: "#mz-tree", t: "메모 줄기", d: "1, 1a, 1a1처럼 가지가 들여쓰기로 보여요. 가지가 깊어지는 곳이 생각이 자라는 곳이에요." },
    { view: "memos", sel: "#mz-inbox", t: "체텔의 응답", d: "새 메모에 다음 날 아침 연결, 먼 연결, 긴장, 질문이 달려요.\n① 연결은 「수락해서 잇기」를 눌러야 링크가 돼요.\n② 질문에는 「메모로 답하기」로 다음 생각을 써요." },
    { view: "memos", sel: "#mz-shuffle", t: "상자 뒤적이기", d: "오래된 메모를 하나 꺼내 지금 생각과 견줘요. 루만이 말한 '상자와의 대화'예요." },
    { sel: "#admin-lock", t: "쓰기는 잠금을 푼 기기에서만", d: "메모 쓰기, 답장, 지우기는 서신 비밀 문구를 아는 사람만 해요. 한 기기에서 한 번 풀면 기억해요. 읽기는 누구나 할 수 있어요." },
    { sel: "#tour-open", t: "다시 보고 싶을 때", d: "언제든 「사용법 알아보기」를 누르면 이 안내가 처음부터 다시 나와요." }
  ];

  let root, spot, pop, idx = 0, target = null, raf = 0;
  function build() {
    if (root) return;
    root = document.createElement("div");
    root.className = "tour";
    root.innerHTML = `<div class="tour-catch"></div><div class="tour-spot"></div>
      <div class="tour-pop" role="dialog" aria-modal="true" aria-labelledby="tour-t">
        <p class="tour-n" id="tour-n"></p><h3 class="tour-t" id="tour-t"></h3><p class="tour-d" id="tour-d"></p>
        <div class="tour-act"><button type="button" class="tour-skip" data-tour="skip">건너뛰기</button>
          <span><button type="button" class="btn" data-tour="prev">이전</button><button type="button" class="btn primary" data-tour="next">다음</button></span></div>
      </div>`;
    document.body.appendChild(root);
    spot = root.querySelector(".tour-spot"); pop = root.querySelector(".tour-pop");
    root.addEventListener("click", (e) => {
      const b = e.target.closest("[data-tour]"); if (!b) return;
      if (b.dataset.tour === "skip") end();
      else if (b.dataset.tour === "prev") go(idx - 1);
      else if (idx >= STEPS.length - 1) end(); else go(idx + 1);
    });
  }
  function start() {
    ls.set(SEEN, "1");
    hideOffer();
    const d = $("#detail"); if (d && d.open) d.close();
    build();
    root.hidden = false; document.body.classList.add("touring");
    window.addEventListener("resize", queue); window.addEventListener("scroll", queue, true);
    document.addEventListener("keydown", onKey);
    go(0);
  }
  function end() {
    if (!root) return;
    root.hidden = true; document.body.classList.remove("touring");
    window.removeEventListener("resize", queue); window.removeEventListener("scroll", queue, true);
    document.removeEventListener("keydown", onKey);
    const b = $("#tour-open"); if (b) b.focus();
  }
  function onKey(e) {
    if (e.key === "Escape") end();
    else if (e.key === "ArrowRight") root.querySelector('[data-tour="next"]').click();
    else if (e.key === "ArrowLeft" && idx > 0) go(idx - 1);
  }
  function go(i) {
    idx = Math.max(0, Math.min(STEPS.length - 1, i));
    const s = STEPS[idx];
    if (s.view && SB.setView) SB.setView(s.view);
    if (s.home && SB.memosHome) SB.memosHome();
    $("#tour-n").textContent = `${idx + 1} / ${STEPS.length}`;
    $("#tour-t").textContent = s.t;
    $("#tour-d").innerHTML = esc(s.d).replace(/\n/g, "<br>");
    root.querySelector('[data-tour="prev"]').disabled = idx === 0;
    root.querySelector('[data-tour="next"]').textContent = idx === STEPS.length - 1 ? "마치기" : "다음";
    setTimeout(() => {
      const el = s.sel ? document.querySelector(s.sel) : null;
      target = el && el.getClientRects().length && el.getBoundingClientRect().width > 0 ? el : null;
      if (target) {
        const r = target.getBoundingClientRect(), narrow = innerWidth < 640;
        // 휴대폰에서는 말풍선이 아래를 덮으니, 대상을 화면 위쪽에 두어요.
        let want = narrow ? 70 : Math.max(70, (innerHeight - Math.min(r.height, innerHeight * .6)) / 2 - 60);
        // 목록의 검색·필터 막대는 화면 위에 붙어 있어서, 그 아래로 대상을 내려요.
        const bar = document.querySelector("#view-list:not([hidden]) .controls");
        if (bar && getComputedStyle(bar).position === "sticky" && !bar.contains(target) && !target.contains(bar)) want = Math.max(want, bar.offsetHeight + 20);
        window.scrollBy({ top: r.top - want, behavior: "instant" });
      }
      place(); setTimeout(place, 420);
      root.querySelector('[data-tour="next"]').focus({ preventScroll: true });
    }, 80);
  }
  function queue() { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); }
  function place() {
    if (!root || root.hidden) return;
    const vw = innerWidth, vh = innerHeight, narrow = vw < 640, pad = 6;
    root.classList.toggle("tour-center", !target);
    if (!target) {
      spot.style.cssText = "display:none";
      pop.style.cssText = narrow ? "left:10px;right:10px;bottom:10px" : `left:${Math.round(vw / 2 - 190)}px;top:${Math.round(vh / 2 - 110)}px`;
      return;
    }
    const r = target.getBoundingClientRect();
    const top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
    const bottom = Math.min(vh - 4, r.bottom + pad), right = Math.min(vw - 4, r.right + pad);
    spot.style.cssText = `display:block;left:${left}px;top:${top}px;width:${Math.max(0, right - left)}px;height:${Math.max(0, bottom - top)}px`;
    if (narrow) { pop.style.cssText = "left:10px;right:10px;bottom:10px"; return; }
    const pw = Math.min(380, vw - 24), ph = pop.offsetHeight || 200;
    let x = Math.min(Math.max(12, r.left), vw - pw - 12), y;
    if (bottom + 12 + ph < vh) y = bottom + 12;
    else if (top - 12 - ph > 0) y = top - 12 - ph;
    else if (right + 12 + pw < vw) { x = right + 12; y = Math.min(Math.max(12, r.top), vh - ph - 12); }
    else if (left - 12 - pw > 0) { x = left - 12 - pw; y = Math.min(Math.max(12, r.top), vh - ph - 12); }
    else y = vh - ph - 12;
    pop.style.cssText = `left:${Math.round(x)}px;top:${Math.round(y)}px;width:${pw}px`;
  }

  // 처음 온 사람에게 한 번만 권해요.
  let offer;
  function hideOffer() { if (offer) { offer.remove(); offer = null; } }
  function showOffer() {
    if (ls.get(SEEN) || offer) return;
    offer = document.createElement("div");
    offer.className = "tour-offer"; offer.setAttribute("role", "status");
    offer.innerHTML = `<span>처음이세요? 2분짜리 사용법 안내가 있어요.</span>
      <button type="button" class="btn primary" data-offer="go">사용법 보기</button><button type="button" class="btn" data-offer="no">괜찮아요</button>`;
    offer.addEventListener("click", (e) => {
      const b = e.target.closest("[data-offer]"); if (!b) return;
      if (b.dataset.offer === "go") start(); else { ls.set(SEEN, "1"); hideOffer(); }
    });
    document.body.appendChild(offer);
  }

  const btn = $("#tour-open");
  if (btn) btn.addEventListener("click", start);
  SB.startTour = start;
  const later = () => setTimeout(showOffer, 1200);
  if (SB.ready) later(); else if (SB.listeners) SB.listeners.push(later); else later();
})();
