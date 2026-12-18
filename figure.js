// 도식(figure) 그리기
// 시트의 「도식」 칸에 든 SVG 코드를 안전하게 걸러서 그려요.
// 허용한 도형·글자 요소와 속성만 남기고, 스크립트·링크·외부 그림·이벤트 속성은 모두 버려요.
(function () {
  "use strict";
  const SB = window.SB = window.SB || {};
  const NS = "http://www.w3.org/2000/svg";
  const TAGS = new Set(["svg", "g", "defs", "marker", "path", "rect", "circle", "ellipse", "line", "polyline",
    "polygon", "text", "tspan", "title", "desc"]);
  const ATTRS = new Set(["viewBox", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "d", "points",
    "transform", "class", "text-anchor", "dominant-baseline", "font-size", "font-weight", "font-style",
    "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "marker-end", "marker-start", "marker-mid",
    "id", "refX", "refY", "markerWidth", "markerHeight", "orient", "markerUnits", "fill", "stroke", "opacity",
    "fill-opacity", "stroke-opacity", "dx", "dy", "role", "aria-label", "preserveAspectRatio", "width", "height"]);
  const URL_REF = /^url\(#([A-Za-z][\w-]*)\)$/;
  const MK = (id, cls) => `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="${cls}" d="M0,0 L10,5 L0,10 z"/></marker>`;
  const STD_DEFS = `<svg xmlns="${NS}"><defs>${MK("a", "ah")}${MK("aA", "ahA")}</defs></svg>`;
  let seq = 0;

  function clean(src) {
    const text = String(src || "").trim();
    if (!/^<svg[\s>]/i.test(text) || text.length > 60000) return null;
    let doc;
    try { doc = new DOMParser().parseFromString(text, "image/svg+xml"); } catch (_) { return null; }
    const root = doc && doc.documentElement;
    if (!root || root.localName !== "svg" || doc.getElementsByTagName("parsererror").length) return null;
    const prefix = "fg" + (++seq) + "-";
    const out = copy(root, prefix);
    if (!out) return null;
    // 기본 화살촉(#a 흐린 색, #aA 강조색)은 시트에 적지 않아도 쓸 수 있게 여기서 넣어요.
    if (!out.querySelector(`[id="${prefix}a"]`) || !out.querySelector(`[id="${prefix}aA"]`)) {
      const std = new DOMParser().parseFromString(STD_DEFS, "image/svg+xml").documentElement;
      const defs = copy(std, prefix).firstElementChild;
      Array.from(defs.children).forEach(m => { if (out.querySelector(`[id="${m.id}"]`)) m.remove(); });
      if (defs.children.length) out.insertBefore(defs, out.firstChild);
    }
    out.removeAttribute("width"); out.removeAttribute("height");
    out.setAttribute("role", "img");
    out.setAttribute("focusable", "false");
    return out;
  }
  function copy(node, prefix) {
    if (node.namespaceURI !== NS || !TAGS.has(node.localName)) return null;
    const el = document.createElementNS(NS, node.localName);
    for (const a of Array.from(node.attributes)) {
      const name = a.name;
      if (a.namespaceURI || !ATTRS.has(name)) continue;          // xlink:href, on* 등은 여기서 걸러져요
      let v = String(a.value);
      if (/javascript:|data:|expression\(|@import/i.test(v)) continue;
      if (/url\(/i.test(v)) {                                     // 문서 안 #id 참조만 허용
        const m = v.trim().match(URL_REF);
        if (!m) continue;
        v = `url(#${prefix}${m[1]})`;
      }
      if (name === "id") v = prefix + v.replace(/[^\w-]/g, "");
      el.setAttribute(name, v);
    }
    for (const ch of Array.from(node.childNodes)) {
      if (ch.nodeType === 3) el.appendChild(document.createTextNode(ch.nodeValue));
      else if (ch.nodeType === 1) { const c = copy(ch, prefix); if (c) el.appendChild(c); }
    }
    return el;
  }

  const esc = (s) => String(s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // 자리표시 HTML을 먼저 넣고, mountFigures로 실제 SVG를 붙여요(문자열로 SVG를 넣지 않으려고).
  SB.figureHTML = (svg, caption, heading) => {
    if (!String(svg || "").trim()) return "";
    const id = "fig-slot-" + (++seq);
    SB._figQueue = SB._figQueue || new Map();
    SB._figQueue.set(id, svg);
    const cap = String(caption || "").split(/\n\s*\n/).map(s => s.trim()).filter(Boolean)
      .map(s => `<p>${esc(s).replace(/\n/g, "<br>")}</p>`).join("");
    return `<figure class="fig"><h3>${esc(heading || "도식")}</h3><div class="fig-svg" data-fig="${id}"></div>${cap ? `<figcaption>${cap}</figcaption>` : ""}</figure>`;
  };
  SB.mountFigures = (scope) => {
    if (!SB._figQueue) return;
    (scope || document).querySelectorAll(".fig-svg[data-fig]").forEach(box => {
      const src = SB._figQueue.get(box.dataset.fig);
      SB._figQueue.delete(box.dataset.fig);
      box.removeAttribute("data-fig");
      const svg = clean(src);
      if (svg) box.appendChild(svg);
      else box.closest(".fig").hidden = true;
    });
  };
})();
