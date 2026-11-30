(function (root) {
  "use strict";

  const waiting = '<div class="athlys-typing-status" role="status">' +
    '<span class="athlys-typing-dots" aria-hidden="true"><i></i><i></i><i></i></span>' +
    '<span>Athlys prépare sa réponse…</span></div>';

  function reveal(target, viewport) {
    if (!target || !target.isConnected || !target.getClientRects().length ||
        root.document.hidden || root.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const text = target.textContent;
    if (!text) return;

    const units = typeof Intl.Segmenter === "function"
      ? Array.from(new Intl.Segmenter("fr", {granularity:"grapheme"}).segment(text), part => part.segment)
      : Array.from(text);
    if (units.length > 140) return;
    let elapsed = 0;
    const schedule = units.map(unit => {
      elapsed += 28;
      const at = elapsed;
      if (/[.!?]/.test(unit)) elapsed += 180;
      return at;
    });
    const visual = root.document.createElement("span");
    visual.setAttribute("aria-hidden", "true");
    const accessible = root.document.createElement("span");
    accessible.className = "athlys-typing-accessible";
    accessible.textContent = text;
    target.replaceChildren(accessible, visual);
    target.classList.add("athlys-reply-revealing");

    const start = root.performance.now();
    let count = 1;
    const listening = new AbortController();
    visual.textContent = units.slice(0, count).join("");

    function finish() {
      if (target.isConnected) {
        visual.textContent = text;
        target.classList.remove("athlys-reply-revealing");
      }
      listening.abort();
    }
    root.document.addEventListener("pointerdown", finish, { once:true, signal:listening.signal });
    root.document.addEventListener("keydown", event => {
      if (event.key === "Escape") finish();
    }, { signal:listening.signal });

    function frame(now) {
      if (listening.signal.aborted) return;
      if (!target.isConnected) { listening.abort(); return; }
      const stick = viewport && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 48;
      let next = count;
      while (next < schedule.length && now - start >= schedule[next]) next++;
      if (next > count) {
        visual.textContent += units.slice(count, next).join("");
        count = next;
        if (stick) viewport.scrollTop = viewport.scrollHeight;
      }
      if (count < units.length) root.requestAnimationFrame(frame);
      else finish();
    }
    root.requestAnimationFrame(frame);
  }

  root.AthlysAssistantTyping = Object.freeze({ waiting, reveal });
})(window);
