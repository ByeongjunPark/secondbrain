(() => {
  "use strict";
  const SB = window.SB, d3 = window.d3;
  const $ = (s) => document.querySelector(s);
  const stage = $("#graph-stage"), canvas = $("#graph"), ctx = canvas.getContext("2d");
  const panel = $("#g-panel-body"), empty = $("#g-empty");
  if (!d3) { empty.hidden = false; empty.textContent = "연결망을 그리는 도구를 불러오지 못했어요. 「체텔이 읽은 것」 보기를 이용해 주세요."; return; }

  const C = {
    ax1: "#4fd1b0", ax2: "#f5b056", ax3: "#b39cff", kw: "#8fa3bf",
    paper: "#dfe4ee", main: "#e8c872", text: "#e8eaf0", muted: "#9aa3b4", halo: "rgba(8,10,14,.92)"
  };
  const reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  let W = 0, H = 0, dpr = 1, t = d3.zoomIdentity;
  let nodes = [], links = [], byId = new Map(), adj = new Map(), sim = null;
  let mode = "all", era = "", region = "", hover = null, selected = null, userMoved = false, papersAll = [];
  const prevPos = new Map();

  const colorOf = (k) => C[k] || C.kw;
  const trunc = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

  // ---------- 그래프 만들기 ----------
  function build() {
    nodes.forEach(n => prevPos.set(n.id, { x: n.x, y: n.y }));
    const papers = papersAll.filter(p => (!era || (era === "본류" ? p.isMain : !p.isMain)) && (!region || (region === "국내" ? p.isDomestic : !p.isDomestic)));
    nodes = []; links = []; byId = new Map(); adj = new Map();
    const add = (n) => { const p = prevPos.get(n.id); if (p) { n.x = p.x; n.y = p.y; } nodes.push(n); byId.set(n.id, n); adj.set(n.id, new Set()); return n; };
    const link = (a, b, type, w = 1) => {
      if (!byId.has(a) || !byId.has(b) || a === b) return;
      links.push({ source: a, target: b, type, w }); adj.get(a).add(b); adj.get(b).add(a);
    };

    // 이론 갈래 허브
    SB.branchStats(papers).forEach(([b, c]) => add({ id: "b:" + b, type: "axis", label: b, col: SB.branchColor(b), count: c,
      r: 11 + 3 * Math.sqrt(c) }));

    // 키워드 집계 (보이는 논문 기준)
    const kwMap = new Map();
    papers.forEach(p => p.kwKeys.forEach(k => {
      if (!kwMap.has(k)) kwMap.set(k, []);
      kwMap.get(k).push(p);
    }));
    const kwNode = (k, ps) => {
      const tally = {};
      ps.forEach(p => p.branchList.forEach(b => { tally[b] = (tally[b] || 0) + 1; }));
      const best = Object.entries(tally).sort((a, b) => b[1] - a[1]);
      const hub = best.length ? (best.length === 1 || best[0][1] > best[1][1] ? best[0][0] : (ps[0].branchList[0] || best[0][0])) : null;
      const e = SB.keywords.get(k);
      return add({ id: "k:" + k, type: "kw", key: k, label: e ? e.label : k, hub, col: hub ? SB.branchColor(hub) : C.kw, count: ps.length, papers: ps,
        r: 3.6 + 2.7 * Math.sqrt(ps.length) });
    };

    if (mode !== "kw") {
      papers.forEach(p => add({ id: "p:" + p._i, type: "paper", paper: p, label: p.title, isMain: p.isMain,
        col: p.branchList.length ? SB.branchColor(p.branchList[0]) : C.paper, r: p.isMain ? 10 : 9 }));
      papers.forEach(p => p.citedFromPapers.forEach(src => link("p:" + p._i, "p:" + src._i, "cite")));
      papers.forEach(p => p.branchList.forEach(b => link("p:" + p._i, "b:" + b, "axis")));
    }
    if (mode === "all") {
      kwMap.forEach((ps, k) => kwNode(k, ps));
      papers.forEach(p => p.kwKeys.forEach(k => link("p:" + p._i, "k:" + k, "kw")));
    }
    if (mode === "kw") {
      kwMap.forEach((ps, k) => kwNode(k, ps));
      const co = new Map();
      papers.forEach(p => {
        const ks = p.kwKeys;
        for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
          const id = ks[i] < ks[j] ? ks[i] + "\u0000" + ks[j] : ks[j] + "\u0000" + ks[i];
          co.set(id, (co.get(id) || 0) + 1);
        }
      });
      co.forEach((w, id) => { const [a, b] = id.split("\u0000"); link("k:" + a, "k:" + b, "co", w); });
      kwMap.forEach((ps, k) => {
        const n = byId.get("k:" + k); if (n.hub) link(n.id, "b:" + n.hub, "axis");
      });
    }
    if (selected && !byId.has(selected.id)) selected = null;
    else if (selected) selected = byId.get(selected.id);
    hover = null;
    simulate();
    renderPanel();
    renderEmpty(papers);
    fillSuggest();
    renderLegend(papers);
  }

  function simulate() {
    if (sim) sim.stop();
    const many = nodes.length > 160;
    sim = d3.forceSimulation(nodes)
      .force("link", d3.forceLink(links).id(d => d.id)
        .distance(l => ({ axis: 150, kw: 72, cite: 90, co: 80 }[l.type] || 60))
        .strength(l => ({ axis: 0.12, kw: 0.55, cite: 0.7, co: Math.min(0.9, 0.25 + 0.15 * l.w) }[l.type] || 0.4)))
      .force("charge", d3.forceManyBody().strength(d => d.type === "axis" ? -900 : d.type === "kw" ? -150 - 30 * Math.sqrt(d.count) : -170).distanceMax(many ? 520 : 640))
      .force("collide", d3.forceCollide(d => d.r + (d.type === "axis" ? 30 : d.type === "paper" ? 14 : 7)).iterations(2))
      .force("x", d3.forceX(0).strength(many ? 0.02 : 0.035))
      .force("y", d3.forceY(0).strength(many ? 0.028 : 0.045))
      .alphaDecay(0.028)
      .on("tick", () => { draw(); if (!userMoved && sim.alpha() > 0.05 && ticks++ % 8 === 0) fit(false); })
      .on("end", () => { if (!userMoved) fit(true); });
    let ticks = 0;
    if (reduced) { sim.stop(); for (let i = 0; i < 320; i++) sim.tick(); fit(false); draw(); }
  }

  // ---------- 그리기 ----------
  function focusSet() {
    const f = hover || selected; if (!f) return null;
    const s = new Set([f.id]); adj.get(f.id).forEach(x => s.add(x)); return s;
  }
  const nodeColor = (n) => n.col || C.kw;
  function draw() {
    if (!W) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(t.x, t.y); ctx.scale(t.k, t.k);
    const fs = focusSet(), k = t.k, grow = k < 1 ? Math.pow(1 / k, 0.75) : 1;
    const R = (n) => n.r * grow;

    // 선
    for (const l of links) {
      const s = l.source, g = l.target;
      if (s.x == null) continue;
      const on = !fs || (fs.has(s.id) && fs.has(g.id) && (s === (hover || selected) || g === (hover || selected)));
      let alpha, color, width = 1 / k;
      if (l.type === "cite") { color = C.main; alpha = on ? 0.9 : 0.12; width = 1.6 / k; ctx.setLineDash([5 / k, 4 / k]); }
      else if (l.type === "axis") { color = g.col || s.col || C.kw; alpha = on ? (fs ? 0.6 : 0.16) : 0.04; }
      else if (l.type === "co") { color = C.kw; alpha = on ? (fs ? 0.7 : 0.16 + 0.08 * Math.min(l.w, 5)) : 0.04; width = (0.8 + 0.6 * Math.min(l.w, 5)) / k; }
      else { color = (g.type === "kw" ? g.col : s.col) || C.kw; alpha = on ? (fs ? 0.8 : 0.28) : 0.05; }
      ctx.globalAlpha = alpha; ctx.strokeStyle = color; ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(g.x, g.y); ctx.stroke();
      if (l.type === "cite") {
        ctx.setLineDash([]);
        // 화살표: 본류(target) 쪽을 가리킴 → 거슬러 올라간 방향
        const ang = Math.atan2(g.y - s.y, g.x - s.x), r = R(g) + 3, ax = g.x - Math.cos(ang) * r, ay = g.y - Math.sin(ang) * r, a = 7 / k;
        ctx.fillStyle = color; ctx.beginPath();
        ctx.moveTo(ax, ay); ctx.lineTo(ax - Math.cos(ang - 0.45) * a, ay - Math.sin(ang - 0.45) * a);
        ctx.lineTo(ax - Math.cos(ang + 0.45) * a, ay - Math.sin(ang + 0.45) * a); ctx.closePath(); ctx.fill();
      }
    }
    ctx.setLineDash([]);

    // 점
    for (const n of nodes) {
      if (n.x == null) continue;
      const dim = fs && !fs.has(n.id), col = nodeColor(n), isF = n === hover || n === selected;
      ctx.globalAlpha = dim ? 0.13 : 1;
      if (n.type === "axis") {
        ctx.shadowColor = col; ctx.shadowBlur = dim ? 0 : 22;
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(n.x, n.y, R(n), 0, 7); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 1.2 / k; ctx.beginPath(); ctx.arc(n.x, n.y, R(n) + 4, 0, 7); ctx.stroke();
      } else if (n.type === "kw") {
        ctx.fillStyle = "rgba(10,12,17,.85)"; ctx.strokeStyle = col; ctx.lineWidth = (isF ? 2.2 : 1.3) / k;
        ctx.beginPath(); ctx.arc(n.x, n.y, R(n), 0, 7); ctx.fill(); ctx.stroke();
      } else if (n.isMain) {
        const r = R(n) * 1.25;
        ctx.shadowColor = C.main; ctx.shadowBlur = dim ? 0 : 14;
        ctx.fillStyle = C.main; ctx.beginPath();
        ctx.moveTo(n.x, n.y - r); ctx.lineTo(n.x + r, n.y); ctx.lineTo(n.x, n.y + r); ctx.lineTo(n.x - r, n.y); ctx.closePath(); ctx.fill();
        ctx.shadowBlur = 0; ctx.strokeStyle = col; ctx.lineWidth = 2 / k; ctx.stroke();
      } else {
        ctx.shadowColor = col; ctx.shadowBlur = dim ? 0 : 8;
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(n.x, n.y, R(n), 0, 7); ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 1.4 / k; ctx.beginPath(); ctx.arc(n.x, n.y, R(n) * 0.42, 0, 7); ctx.stroke();
      }
      if (isF) { ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5 / k; ctx.beginPath(); ctx.arc(n.x, n.y, R(n) + 5 / k + 2, 0, 7); ctx.stroke(); }
    }

    // 글자: 중요한 것부터 그리고, 이미 그린 이름표와 겹치면 건너뛰어요
    ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.lineJoin = "round";
    const cands = [];
    for (const n of nodes) {
      if (n.x == null) continue;
      const inF = fs && fs.has(n.id), isF = n === hover || n === selected;
      if (fs && !inF && n.type !== "axis") continue;
      if (n.type === "kw" && !inF && !isF && n.count < (W < 600 ? 3 : 2) && k < 1.4) continue;
      if (n.type === "paper" && !inF && !isF && W < 600 && !n.isMain && k < 1.3) continue;
      let pr, size = 12, weight = 500, text = n.label, color = C.text;
      if (n.type === "axis") { pr = 1000 + n.count; size = 15; weight = 700; color = n.col; }
      else if (n.type === "kw") { pr = 100 + n.count * 10; size = 11.5 + Math.min(4, n.count - 1); color = inF || !fs ? "#d7dce6" : C.muted; }
      else { pr = 300 + (n.isMain ? 5 : 0); size = 12; weight = 600; text = trunc(n.label, isF ? 70 : 26); color = n.isMain ? C.main : "#f3f5f9"; }
      if (isF) pr += 5000; else if (inF) pr += 2000;
      cands.push({ n, pr, size, weight, text, color, dim: fs && !inF });
    }
    cands.sort((a, b) => b.pr - a.pr);
    const boxes = obstacles();
    const nObs = boxes.length;
    const hitObs = b => boxes.slice(0, nObs).some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
    for (const c of cands) {
      const { n } = c;
      ctx.font = `${c.weight} ${c.size / k}px "Pretendard Variable", Pretendard, system-ui, sans-serif`;
      const wpx = ctx.measureText(c.text).width * k, hpx = c.size * 1.25;
      const off = R(n) + 4 / k;
      const hit = b => boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
      const half = wpx / 2 / k + off;
      const at = (x, y) => { const sx = t.applyX(x), sy = t.applyY(y); return [sx - wpx / 2 - 3, sy - 1, sx + wpx / 2 + 3, sy + hpx]; };
      const tries = n.type === "kw" ? [[n.x, n.y + off]]
        : [[n.x, n.y + off], [n.x, n.y - off - hpx / k], [n.x + half, n.y - hpx / 2 / k], [n.x - half, n.y - hpx / 2 / k]];
      let x = null, y = null, box = null;
      for (const [tx, ty] of tries) {
        const b = at(tx, ty);
        if (b[0] < 2 || b[2] > W - 2 || b[1] < 2 || b[3] > H - 2) continue;
        if (c.pr >= 5000 ? !hitObs(b) : !hit(b)) { x = tx; y = ty; box = b; break; }
      }
      if (y == null && n.type === "axis") {
        for (const [tx, ty] of tries) {
          const b = at(tx, ty);
          if (b[0] < 2 || b[2] > W - 2 || b[1] < 2 || b[3] > H - 2 || hitObs(b)) continue;
          x = tx; y = ty; box = b; break;
        }
      }
      if (y == null) continue;
      boxes.push(box);
      ctx.globalAlpha = c.dim ? 0.3 : 1;
      ctx.strokeStyle = C.halo; ctx.lineWidth = 3.5 / k; ctx.strokeText(c.text, x, y);
      ctx.fillStyle = c.color; ctx.fillText(c.text, x, y);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
  }
  let raf = 0;
  const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };

  // ---------- 크기·확대 ----------
  function obstacles() {
    const sr = stage.getBoundingClientRect(), out = [];
    stage.querySelectorAll(".g-toolbar > *, .g-legend, .g-zoom").forEach(el => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      out.push([r.left - sr.left - 4, r.top - sr.top - 4, r.right - sr.left + 4, r.bottom - sr.top + 4]);
    });
    return out;
  }
  function chromeEdges() {
    const sr = stage.getBoundingClientRect();
    let top = 0, bottom = 0;
    stage.querySelectorAll(".g-toolbar > *").forEach(el => { const r = el.getBoundingClientRect(); if (r.height) top = Math.max(top, r.bottom - sr.top); });
    const lg = stage.querySelector(".g-legend"), r = lg && lg.getBoundingClientRect();
    if (r && r.height) bottom = sr.bottom - r.top;
    return { top, bottom };
  }
  function resize() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    draw();
  }
  const zoom = d3.zoom().scaleExtent([0.15, 8])
    .on("zoom", (e) => { t = e.transform; if (e.sourceEvent) userMoved = true; redraw(); });
  function fit(animate) {
    if (!W || !nodes.length) return;
    const xs = nodes.map(n => n.x).filter(Number.isFinite), ys = nodes.map(n => n.y).filter(Number.isFinite);
    if (!xs.length) return;
    const ce = chromeEdges();
    const pad = W < 600 ? 56 : 80, top = Math.max(W < 600 ? 110 : 80, ce.top + 44), bot = Math.max(pad, ce.bottom + 36);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = Math.max(0.2, Math.min(2.4, Math.min((W - 2 * pad) / Math.max(1, x1 - x0), (H - bot - top) / Math.max(1, y1 - y0))));
    const tr = d3.zoomIdentity.translate(W / 2 - k * (x0 + x1) / 2, top + (H - bot - top) / 2 - k * (y0 + y1) / 2).scale(k);
    const sel = d3.select(canvas);
    (animate && !reduced ? sel.transition().duration(500) : sel).call(zoom.transform, tr);
  }
  function centerOn(n) {
    const k = Math.max(t.k, 1.5);
    const tr = d3.zoomIdentity.translate(W / 2 - k * n.x, H / 2 - k * n.y).scale(k);
    userMoved = true;
    (reduced ? d3.select(canvas) : d3.select(canvas).transition().duration(600)).call(zoom.transform, tr);
  }

  // ---------- 고르기 ----------
  function nodeAt(px, py) {
    const [x, y] = t.invert([px, py]);
    let best = null, bd = Infinity;
    const tol = 8 / t.k, grow = t.k < 1 ? Math.pow(1 / t.k, 0.75) : 1;
    for (const n of nodes) {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < n.r * grow + tol && d < bd) { best = n; bd = d; }
    }
    return best;
  }
  const drag = d3.drag()
    .container(canvas)
    .clickDistance(4)
    .subject((e) => { const n = nodeAt(e.x, e.y); if (n) { n.x0 = n.x; } return n || undefined; })
    .on("start", (e) => { canvas.classList.add("dragging"); if (!e.active && sim) sim.alphaTarget(0.25).restart(); e.subject.fx = e.subject.x; e.subject.fy = e.subject.y; userMoved = true; })
    .on("drag", (e) => { const [x, y] = t.invert([e.x, e.y]); e.subject.fx = x; e.subject.fy = y; })
    .on("end", (e) => { canvas.classList.remove("dragging"); if (!e.active && sim) sim.alphaTarget(0); e.subject.fx = null; e.subject.fy = null; });
  d3.select(canvas).call(drag).call(zoom).on("dblclick.zoom", null);

  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const r = canvas.getBoundingClientRect();
    const n = nodeAt(e.clientX - r.left, e.clientY - r.top);
    if (n !== hover) { hover = n; canvas.classList.toggle("pointing", !!n); redraw(); }
  });
  canvas.addEventListener("pointerleave", () => { if (hover) { hover = null; redraw(); } });
  canvas.addEventListener("click", (e) => {
    const r = canvas.getBoundingClientRect();
    const n = nodeAt(e.clientX - r.left, e.clientY - r.top);
    select(n);
  });
  canvas.addEventListener("dblclick", (e) => {
    const r = canvas.getBoundingClientRect();
    const n = nodeAt(e.clientX - r.left, e.clientY - r.top);
    if (n && n.type === "paper") SB.openDetail(n.paper);
  });

  function select(n) {
    selected = n || null; renderPanel(); redraw();
  }


  // ---------- 연결망 읽기: 실제 데이터로 계산 ----------
  // 논문과 개념 묶음을 점으로, "이 논문이 이 묶음을 붙들었다"를 선으로 보는 두 종류 연결망(이분 연결망)이에요.
  // 매개 중심성은 Brandes 알고리즘으로 구해요. 점 사이 최단 경로 가운데 그 점을 지나는 몫을 모두 더한 값을
  // (n-1)(n-2)로 나눠 0~1 사이로 맞춰요(방향 없는 연결망의 표준 정규화).
  function betweenness(adj) {
    const ids = [...adj.keys()], CB = new Map(ids.map(i => [i, 0]));
    for (const s of ids) {
      const stack = [], P = new Map(), sigma = new Map(), d = new Map();
      ids.forEach(i => { P.set(i, []); sigma.set(i, 0); d.set(i, -1); });
      sigma.set(s, 1); d.set(s, 0);
      const q = [s]; let h = 0;
      while (h < q.length) {
        const v = q[h++]; stack.push(v);
        for (const w of adj.get(v)) {
          if (d.get(w) < 0) { d.set(w, d.get(v) + 1); q.push(w); }
          if (d.get(w) === d.get(v) + 1) { sigma.set(w, sigma.get(w) + sigma.get(v)); P.get(w).push(v); }
        }
      }
      const delta = new Map(ids.map(i => [i, 0]));
      while (stack.length) {
        const w = stack.pop();
        for (const v of P.get(w)) delta.set(v, delta.get(v) + sigma.get(v) / sigma.get(w) * (1 + delta.get(w)));
        if (w !== s) CB.set(w, CB.get(w) + delta.get(w));
      }
    }
    const n = ids.length, scale = n > 2 ? 1 / ((n - 1) * (n - 2)) : 1;
    CB.forEach((v, k) => CB.set(k, v * scale));
    return CB;
  }
  let A = null;
  function analyze(ps) {
    const adj = new Map();
    const add = (id) => { if (!adj.has(id)) adj.set(id, new Set()); };
    ps.forEach(p => { add("p:" + p._i); p.kwKeys.forEach(k => { add("k:" + k); adj.get("p:" + p._i).add("k:" + k); adj.get("k:" + k).add("p:" + p._i); }); });
    const bc = betweenness(adj);
    const groups = [...SB.keywords.values()].filter(e => e.kind === "개념").map(e => {
      const br = new Set(); e.papers.forEach(p => p.branchList.forEach(b => br.add(b)));
      return { key: e.key, label: e.label, n: e.papers.length, branches: [...br], bc: bc.get("k:" + e.key) || 0 };
    });
    const byN = [...groups].sort((a, b) => b.n - a.n || b.bc - a.bc || a.label.localeCompare(b.label));
    const byBC = [...groups].sort((a, b) => b.bc - a.bc || b.n - a.n);
    const nbr = new Map(ps.map(p => [p, new Set()]));
    ps.forEach(p => p.kwKeys.forEach(k => (SB.keywords.get(k).papers).forEach(q => { if (q !== p && nbr.has(q)) nbr.get(p).add(q); })));
    const papers = ps.map(p => ({ p, bc: bc.get("p:" + p._i) || 0, deg: nbr.get(p).size }));
    const pairs = new Set(); ps.forEach(p => nbr.get(p).forEach(q => pairs.add(p._i < q._i ? p._i + "-" + q._i : q._i + "-" + p._i)));
    const seen = new Set(); let comps = 0, largest = 0;
    ps.forEach(p => { if (seen.has(p)) return; comps++; let c = 0; const st = [p]; seen.add(p);
      while (st.length) { const x = st.pop(); c++; nbr.get(x).forEach(y => { if (!seen.has(y)) { seen.add(y); st.push(y); } }); }
      largest = Math.max(largest, c); });
    const bs = SB.branchStats(ps).filter(([, c]) => c >= 3).map(([b]) => b);
    const gaps = [];
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++)
      if (!groups.some(g => g.branches.includes(bs[i]) && g.branches.includes(bs[j]))) gaps.push([bs[i], bs[j]]);
    const raws = new Set(), reps = new Set();
    ps.forEach(p => p.concepts.forEach(c => { raws.add(normKey(c.raw)); reps.add(c.repKey); }));
    const other = [...SB.keywords.values()].filter(e => e.kind !== "개념").length;
    A = { groups, byN, byBC, papers, pairs: pairs.size, comps, largest, gaps, bs, raws: raws.size, reps: reps.size, other,
      shared: groups.filter(g => g.n >= 2).length, isolated: papers.filter(x => x.deg === 0).length,
      rankN: new Map(byN.map((g, i) => [g.key, i + 1])), rankBC: new Map(byBC.map((g, i) => [g.key, i + 1])) };
    SB.networkReading = A;
    return A;
  }
  const normKey = (s) => SB.normKey(s);
  const fmt = (x) => x.toFixed(2);

  // ---------- 옆 패널 ----------
  const esc = (s) => SB.esc(s);
  const paperItem = (p) => `<li><button type="button" data-node="p:${p._i}"><span class="t">${p.isMain ? '<span class="badge classic">본류</span> ' : ""}${esc(p.title)}</span><span class="m">${esc(SB.shortAuthors(p.authors))}${p.year ? " · " + esc(p.year) : ""}${p.journal ? " · " + esc(p.journal) : ""}</span></button></li>`;
  const kwBtn = (key, label, c) => `<button type="button" class="kwbtn" data-node="k:${esc(key)}">${esc(label)}${c ? `<small>${c}</small>` : ""}</button>`;
  function topKeywords(papers, limit, exclude) {
    const m = new Map();
    papers.forEach(p => p.kwKeys.forEach(k => { if (k !== exclude) m.set(k, (m.get(k) || 0) + 1); }));
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit)
      .map(([k, c]) => kwBtn(k, (SB.keywords.get(k) || {}).label || k, c)).join("");
  }

  function readingHtml(ps) {
    const a = analyze(ps);
    const gBtn = (g, extra) => `<button type="button" class="kwbtn" data-node="k:${esc(g.key)}">${esc(g.label)}<small>${extra}</small></button>`;
    const pBtn = (x, extra) => `<li><button type="button" data-node="p:${x.p._i}"><span class="t">${esc(x.p.title)}</span><span class="m">${esc(SB.shortAuthors(x.p.authors))}${x.p.year ? " · " + esc(x.p.year) : ""} · ${extra}</span></button></li>`;
    const center = a.byN.slice(0, 5), bridge = a.byBC.filter(g => g.bc > 0).slice(0, 5);
    const bridgeP = [...a.papers].sort((x, y) => y.bc - x.bc).filter(x => x.bc > 0).slice(0, 3);
    const thin = [...a.papers].sort((x, y) => x.deg - y.deg || x.bc - y.bc).filter(x => x.deg <= 2).slice(0, 4);
    const top = a.byBC[0];
    return `
      <h3>연결망 읽기</h3>
      <div class="g-read">
        <p>원래 키워드 표기 ${a.raws}개를 뜻이 같은 것끼리 모으면 대표 개념 ${a.reps}개, 이것을 가까운 것끼리 다시 모으면 개념 묶음 ${a.groups.length}개예요. 방법과 대상(맥락)을 가리키는 묶음 ${a.other}개는 생각의 연결이 아니라서 선을 긋지 않았어요.</p>
        <p>지금 논문 ${ps.length}편 가운데 개념 묶음을 하나라도 나누는 논문 쌍은 ${a.pairs}쌍이에요. 서로 이어진 덩어리는 ${a.comps}개${a.comps === 1 ? "로, 모든 논문이 어떤 길로든 이어져 있어요" : `이고 가장 큰 덩어리에 ${a.largest}편이 있어요`}. 다른 논문과 묶음을 하나도 나누지 않는 논문은 ${a.isolated}편이에요.</p>
      </div>
      <h4>중심 개념 <span>가장 많은 논문이 붙든 묶음</span></h4>
      <div class="kwcloud">${center.map(g => gBtn(g, g.n + "편")).join("")}</div>
      <h4>다리 개념 <span>서로 떨어진 논문들을 잇는 묶음 (매개 중심성)</span></h4>
      <div class="kwcloud">${bridge.map(g => gBtn(g, "갈래 " + g.branches.length + " · " + fmt(g.bc))).join("")}</div>
      ${top ? `<p class="hint">「${esc(top.label)}」 묶음이 빠지면 많은 논문 쌍이 가장 가까운 길을 잃어요. 이 묶음이 ${top.branches.length}개 갈래의 논문 ${top.n}편을 잇고 있어서예요. 숫자는 두 점 사이 가장 짧은 길 가운데 그 묶음을 지나는 몫이에요(0~1).</p>` : ""}
      ${bridgeP.length ? `<h4>다리 논문 <span>다른 갈래의 논문들을 이어 주는 논문</span></h4><ul class="plist">${bridgeP.map(x => pBtn(x, "이어진 논문 " + x.deg + "편 · " + fmt(x.bc))).join("")}</ul>` : ""}
      ${thin.length ? `<h4>덜 이어진 논문 <span>다른 논문과 나누는 개념이 적은 논문</span></h4><ul class="plist">${thin.map(x => pBtn(x, "이어진 논문 " + x.deg + "편")).join("")}</ul>` : ""}
      ${a.gaps.length ? `<h4>아직 비어 있는 다리 <span>논문이 3편 이상인 갈래 ${a.bs.length}개 가운데, 함께 붙든 개념 묶음이 하나도 없는 쌍. 다음에 읽을 논문을 고를 때 볼 만한 자리예요</span></h4>
        <ul class="g-gaps">${a.gaps.slice(0, 5).map(([x, y]) => `<li><span style="--c:${SB.branchColor(x)}">${esc(x)}</span> ↔ <span style="--c:${SB.branchColor(y)}">${esc(y)}</span></li>`).join("")}</ul>` : ""}
      <p class="hint g-caveat">논문이 ${ps.length}편뿐인 작은 연결망이라 순위는 논문 한두 편에도 크게 바뀌어요. 키워드는 체텔이 붙였고 묶음은 판단이 들어간 것이라, 시트 「개념 묶음」 탭에서 고치면 연결망도 따라 바뀌어요. 생성형 AI 묶음에는 ChatGPT, GPT-4 같은 도구 이름도 모여 있어서 실제보다 커 보일 수 있어요.</p>`;
  }
  function renderPanel() {
    const ps = papersAll;
    if (!ps.length) { panel.innerHTML = `<p class="kind">Overview</p><p class="hint">${esc(SB.loadError || "아직 쌓인 논문이 없어요. 아침 요약이 시트에 기록되면 연결망이 자라요.")}</p>`; return; }
    const n = selected;
    if (!n) {
      const recent = [...ps].sort((a, b) => (b.date || "").localeCompare(a.date || "") || b._i - a._i).slice(0, 6);
      panel.innerHTML = `
        <p class="kind">Overview</p>
        <h2 class="serif">체텔의 연결망</h2>
        <p class="hint">큰 빛나는 점은 생각의 갈래, 채운 점은 논문, 빈 고리는 개념 묶음이에요. 논문이 어떤 개념을 붙들면 그 묶음과 선으로 이어지고, 두 논문이 같은 묶음에 닿으면 두 논문의 생각이 이어진 거예요. 점을 누르면 이어진 내용이 여기에 나와요.</p>
        <h3>생각의 갈래</h3><div class="kwcloud">${SB.branchStats(ps).map(([b, c]) => `<button type="button" class="kwbtn br" style="--c:${SB.branchColor(b)}" data-node="b:${esc(b)}"><i></i>${esc(b)}<small>${c}</small></button>`).join("")}</div>
        ${readingHtml(ps)}
        <h3>최근에 읽은 논문</h3><ul class="plist">${recent.map(paperItem).join("")}</ul>`;
      return;
    }
    if (n.type === "kw") {
      const e = SB.keywords.get(n.key) || { papers: n.papers, label: n.label, reps: new Map(), desc: "" };
      const a = A || analyze(ps), g = a.groups.find(x => x.key === n.key);
      const reps = [...e.reps.values()].sort((x, y) => y.papers.length - x.papers.length || x.label.localeCompare(y.label));
      const repLi = reps.map(r => {
        const others = [...r.raws].filter(x => normKey(x) !== normKey(r.label));
        return `<li><b>${esc(r.label)}</b> <small>${r.papers.length}편</small>${others.length ? `<span class="m">원래 표기: ${others.map(esc).join(", ")}</span>` : ""}</li>`;
      }).join("");
      panel.innerHTML = `
        <p class="kind">Concept cluster · ${e.papers.length}편</p>
        <h2>${esc(e.label)}</h2>
        ${e.desc ? `<p class="hint" style="color:var(--text)">${esc(e.desc)}</p>` : ""}
        ${g ? `<div class="g-place">
          <span><b>${g.n}</b>편이 붙듦<small>중심 ${a.rankN.get(g.key)}위 / ${a.groups.length}</small></span>
          <span><b>${fmt(g.bc)}</b>다리 지수<small>매개 중심성 ${a.rankBC.get(g.key)}위</small></span>
          <span><b>${g.branches.length}</b>갈래를 이음</span>
        </div>
        <div class="badges" style="margin-top:8px">${g.branches.map(SB.branchBadge).join("")}</div>` : ""}
        <h3>묶인 대표 개념</h3><ul class="g-reps">${repLi}</ul>
        <h3>이 묶음에 닿은 논문</h3><ul class="plist">${e.papers.map(paperItem).join("")}</ul>
        <h3>함께 붙든 묶음</h3><div class="kwcloud">${topKeywords(e.papers, 14, n.key) || '<span class="hint">아직 없어요</span>'}</div>
        <div class="panel-actions"><button type="button" class="btn" data-list-kw="${esc(n.key)}">목록에서 모아 보기</button></div>`;
      return;
    }
    if (n.type === "axis") {
      const aps = ps.filter(p => p.branchList.includes(n.label));
      panel.innerHTML = `
        <p class="kind">Line of Thought · ${aps.length}편</p>
        <h2 class="serif" style="color:${n.col}">${esc(n.label)}</h2>
        <h3>이 갈래의 핵심 개념</h3><div class="kwcloud">${topKeywords(aps, 18) || '<span class="hint">아직 없어요</span>'}</div>
        <h3>논문</h3><ul class="plist">${aps.map(paperItem).join("")}</ul>`;
      return;
    }
    const p = n.paper;
    const from = p.citedFromPapers.length ? `<h3>인용 사슬로 이어진 논문</h3><ul class="plist">${p.citedFromPapers.map(paperItem).join("")}</ul>` : "";
    const kids = ps.filter(x => x.citedFromPapers.includes(p));
    const down = kids.length ? `<h3>이 논문을 잇는 논문</h3><ul class="plist">${kids.map(paperItem).join("")}</ul>` : "";
    panel.innerHTML = `
      <p class="kind">${p.isMain ? "Foundational · 본류" : "Paper"}${p.date ? " · " + esc(p.date) + " 읽음" : ""}</p>
      <h2 class="serif">${p.doi ? `<a href="${SB.doiUrl(p.doi)}" target="_blank" rel="noopener" style="color:inherit">${esc(p.title)}</a>` : esc(p.title)}</h2>
      <p class="hint">${esc(p.authors || "")}${p.year ? ` (${esc(p.year)})` : ""}${p.journal ? ". " + esc(p.journal) : ""}</p>
      <div class="badges" style="margin-top:10px">${p.isMain ? '<span class="badge classic">본류</span>' : ""}${p.branchList.map(SB.branchBadge).join("")}</div>
      ${p.aim ? `<h3>연구 목적</h3><p class="hint" style="color:var(--text)">${esc(p.aim)}</p>` : ""}
      ${p.concepts.some(c => c.kind === "개념") ? `<h3>개념</h3><div class="kwcloud">${p.concepts.filter(c => c.kind === "개념").map(c => `<button type="button" class="kwbtn" data-node="k:${esc(c.gkey)}" title="묶음: ${esc(c.group)}">${esc(c.raw)}<small>${esc(c.group)}</small></button>`).join("")}</div>` : ""}
      ${p.concepts.some(c => c.kind !== "개념") ? `<p class="hint" style="margin-top:8px">방법·대상: ${p.concepts.filter(c => c.kind !== "개념").map(c => esc(c.raw)).join(", ")}</p>` : ""}
      ${p.schema ? `<h3>선생님의 세 축으로 넓히기</h3><p class="hint" style="color:var(--text)">${esc(p.schema)}</p>` : ""}
      ${from}${down}
      <div class="panel-actions">
        <button type="button" class="btn primary" data-open="${p._i}">요약 전체 보기</button>
        ${p.doi ? `<a class="btn" href="${SB.doiUrl(p.doi)}" target="_blank" rel="noopener">원문 (DOI)</a>` : ""}
      </div>`;
  }
  panel.addEventListener("click", (e) => {
    const o = e.target.closest("[data-open]");
    if (o) { const p = papersAll.find(x => x._i === +o.dataset.open); if (p) SB.openDetail(p); return; }
    const lk = e.target.closest("[data-list-kw]");
    if (lk) { const sel = $("#kw"); sel.value = lk.dataset.listKw; sel.dispatchEvent(new Event("change")); SB.setView("list"); return; }
    const b = e.target.closest("[data-node]");
    if (b) focusNode(b.dataset.node);
  });

  function focusNode(id) {
    if (!byId.has(id)) {
      if ((id.startsWith("k:") || id.startsWith("b:")) && mode === "cite") setMode("all");
      else if (id.startsWith("p:") && mode === "kw") setMode("all");
      if (!byId.has(id) && (era || region)) { if (era) setEra(""); if (region) setRegion(""); }
    }
    const n = byId.get(id); if (!n) return;
    select(n);
    const go = () => { if (n.x != null) centerOn(n); };
    if (n.x == null) setTimeout(go, 120); else go();
  }
  SB.focusNode = focusNode;

  function renderLegend(papers) {
    const bs = SB.branchStats(papers);
    document.getElementById("g-legend").innerHTML =
      `<span><i class="lg lg-hub"></i>생각의 갈래</span><span><i class="lg lg-paper"></i>논문</span><span><i class="lg lg-kw"></i>개념 묶음</span><span><i class="lg lg-classic"></i>본류</span><span><i class="lg lg-cite"></i>인용 사슬</span>`;
  }

  // ---------- 찾기·모드 ----------
  function fillSuggest() {
    const opts = [];
    SB.branchStats(papersAll).forEach(([b]) => opts.push(b));
    SB.keywords.forEach(e => { if (e.kind !== "개념") return; opts.push(e.label); e.reps.forEach(r => { opts.push(r.label); r.raws.forEach(x => opts.push(x)); }); });
    papersAll.forEach(p => opts.push(p.title));
    $("#g-suggest").innerHTML = [...new Set(opts)].map(o => `<option value="${esc(o)}"></option>`).join("");
  }
  function search(q) {
    q = q.trim().toLowerCase(); if (!q) return;
    const br = SB.branchStats(papersAll).find(([b]) => b.toLowerCase() === q);
    if (br) return focusNode("b:" + br[0]);
    const cg = [...SB.keywords.values()].filter(e => e.kind === "개념");
    const names = (e) => [e.label, ...[...e.reps.values()].flatMap(r => [r.label, ...r.raws])].map(x => x.toLowerCase());
    const kw = cg.find(e => names(e).includes(q)) || cg.find(e => names(e).some(x => x.includes(q))) || null;
    const paper = papersAll.find(p => p.title.toLowerCase() === q) || (!kw && papersAll.find(p => p._hay.includes(q)));
    if (paper && (!kw || paper.title.toLowerCase() === q)) focusNode("p:" + paper._i);
    else if (kw) focusNode("k:" + kw.key);
  }
  const gq = $("#g-q");
  gq.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); search(gq.value); } });
  gq.addEventListener("change", () => search(gq.value));

  function setMode(m) {
    mode = m; userMoved = false;
    document.querySelectorAll("[data-mode]").forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === m));
    build();
  }
  function setEra(v) {
    era = v; userMoved = false;
    document.querySelectorAll("[data-era]").forEach(b => b.setAttribute("aria-pressed", b.dataset.era === v));
    build();
  }
  document.querySelectorAll("[data-mode]").forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));
  document.querySelectorAll("[data-era]").forEach(b => b.addEventListener("click", () => setEra(b.dataset.era)));
  function setRegion(v) {
    region = v; userMoved = false;
    document.querySelectorAll("[data-region]").forEach(b => b.setAttribute("aria-pressed", b.dataset.region === v));
    build();
  }
  document.querySelectorAll("[data-region]").forEach(b => b.addEventListener("click", () => setRegion(b.dataset.region)));
  $("#z-in").onclick = () => d3.select(canvas).transition().duration(250).call(zoom.scaleBy, 1.4);
  $("#z-out").onclick = () => d3.select(canvas).transition().duration(250).call(zoom.scaleBy, 1 / 1.4);
  $("#z-fit").onclick = () => { userMoved = false; fit(true); };

  function renderEmpty(papers) {
    if (!papersAll.length) { empty.hidden = false; empty.textContent = SB.loadError || "아직 쌓인 논문이 없어요. 아침 요약이 시트에 기록되면 연결망이 여기서 자라요."; }
    else if (!papers.length) { empty.hidden = false; empty.textContent = region === "국내" ? "아직 국내 논문이 없어요. 아침 요약이 국내 논문을 쌓으면 여기에 함께 그려져요." : era === "본류" ? "아직 본류 논문이 없어요." : "이 구분에 해당하는 논문이 없어요."; }
    else if (mode === "cite" && !links.some(l => l.type === "cite")) { empty.hidden = false; empty.textContent = "아직 인용 사슬로 이어진 논문이 없어요. 본류 논문이 쌓이면 계보가 그려져요."; empty.style.top = "auto"; empty.style.bottom = "56px"; }
    else { empty.hidden = true; empty.style.top = ""; empty.style.bottom = ""; }
  }

  // ---------- 시작 ----------
  new ResizeObserver(() => { const had = W; resize(); if (!had || !userMoved) fit(false); }).observe(stage);
  SB.onShow = () => { resize(); if (!userMoved) fit(false); };
  const start = (papers) => { papersAll = papers || []; build(); };
  if (SB.ready) start(SB.state.papers); else SB.listeners.push(start);
  resize();
})();
