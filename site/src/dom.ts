/** Makes an element. Text always goes in as text, never as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: { class?: string; text?: string; attrs?: Record<string, string> } = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [k, v] of Object.entries(props.attrs ?? {})) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

export function byId<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`The page has no #${id}`);
  return node as T;
}

export const secs = (n: number) => `${n.toFixed(1)} s`;

/** A reply, with every copied value marked where it appears. */
export function marked(reply: string, values: string[]): HTMLElement {
  const p = el("p");
  const safe = values.filter(Boolean).sort((a, b) => b.length - a.length).map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!safe.length) return el("p", { text: reply });
  const cut = new RegExp(`(?<![\\p{L}\\p{N}])(${safe.join("|")})(?![\\p{L}\\p{N}])`, "giu");
  let from = 0;
  for (const m of reply.matchAll(cut)) {
    p.append(reply.slice(from, m.index), el("mark", { text: m[0] }));
    from = m.index + m[0].length;
  }
  p.append(reply.slice(from));
  return p;
}
