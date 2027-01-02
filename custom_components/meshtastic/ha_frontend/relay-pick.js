/*
 * SPDX-FileCopyrightText: 2026 MT_SW
 *
 * SPDX-License-Identifier: MIT
 *
 * Jak w aplikacji: radio zapisuje tylko końcówkę numeru przekaźnika, więc gdy pasuje do niej kilka węzłów,
 * po kliknięciu plakietki wybiera się, który otworzyć. Przy jednym otwiera się od razu.
 */

export function pickRelay(matches, hass, onPick) {
  if (matches.length < 2) {
    if (matches.length) onPick(matches[0]);
    return;
  }
  console.info("MT_SW: przekaźnik pasuje do kilku węzłów", matches.length);
  const pl = (hass?.language || "pl").startsWith("pl");
  const add = (parent, tag, css, text) => {
    const el = document.createElement(tag);
    el.style.cssText = css;
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  };
  const shade = add(document.body, "div",
    "position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.5)");
  const close = () => shade.remove();
  shade.addEventListener("click", (e) => e.target === shade && close());
  const box = add(shade, "div",
    "width:min(360px,100%);max-height:100%;overflow-y:auto;box-sizing:border-box;padding:16px;border-radius:24px;text-align:center;" +
    "background:var(--card-background-color,#fff);color:var(--primary-text-color,#000);font-family:var(--paper-font-body1_-_font-family,sans-serif)");
  box.setAttribute("role", "dialog");
  add(box, "h3", "margin:0 0 8px", pl ? "Który to węzeł?" : "Which node is it?");
  add(box, "p", "margin:0 0 12px;font-size:14px", pl
    ? "Radio zapisuje tylko końcówkę numeru węzła, przez który przyszło. Pasuje do niej kilka węzłów — wybierz, który otworzyć."
    : "The radio records only the end of the number of the node it came through. Several nodes match it — choose the one to open.");
  const list = add(box, "div", "display:flex;flex-wrap:wrap;justify-content:center;gap:8px");
  for (const node of matches) {
    const value = node.node_id >>> 0;
    const [r, g, b] = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
    const dark = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
    add(list, "button",
      `min-width:4.5em;padding:8px 12px;border:0;border-radius:8px;cursor:pointer;font:inherit;background:rgb(${r},${g},${b});color:${dark ? "#000" : "#fff"}`,
      node.short_name || node.node_hex).addEventListener("click", () => {
        close();
        onPick(node);
      });
  }
  add(box, "button", "margin-top:16px;padding:10px 24px;border:1px solid var(--divider-color,#ccc);border-radius:8px;background:none;color:inherit;font:inherit;cursor:pointer",
    pl ? "Anuluj" : "Cancel").addEventListener("click", close);
}
