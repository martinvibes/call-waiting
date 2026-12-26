// The docs page: its side nav marks the part you are reading.

import "@fontsource-variable/gabarito/wght.css";
import "@fontsource/jersey-10/latin-400.css";
import "./style.css";
import { byId } from "./dom";

const toc = byId("toc");
const links = [...toc.querySelectorAll<HTMLAnchorElement>("a")];
const parts = links.map((a) => byId(a.hash.slice(1)));

function mark() {
  const top = (i: number) => parts[i].getBoundingClientRect().top;
  let now = Math.max(0, parts.findLastIndex((_, i) => top(i) < innerHeight * 0.3));
  // The last parts can't reach the top of a tall screen: there, the one you pressed counts if you can see it.
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) {
    const pressed = links.findIndex((a) => a.hash === location.hash);
    now = pressed >= 0 && top(pressed) >= 0 ? pressed : parts.length - 1;
  }
  if (links[now].getAttribute("aria-current")) return;
  for (const [i, a] of links.entries()) {
    if (i === now) a.setAttribute("aria-current", "true");
    else a.removeAttribute("aria-current");
  }
  // On a phone the nav is one row that scrolls sideways.
  const { offsetLeft, offsetWidth } = links[now];
  toc.scrollTo({ left: offsetLeft - (toc.clientWidth - offsetWidth) / 2 });
}
addEventListener("scroll", mark, { passive: true });
addEventListener("resize", mark);
addEventListener("hashchange", mark);
mark();
