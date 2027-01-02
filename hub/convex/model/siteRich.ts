/**
 * Texte mis en forme (Portable Text de Sanity). L'éditeur travaille sur un arbre simple, sans HTML en texte. Deux promesses : un bloc
 * que l'on n'a pas touché revient exactement comme il était, et un bloc que le hub ne connaît pas (photo, vidéo) n'est jamais perdu.
 */
export interface Span { _type: "span"; _key?: string; text: string; marks?: string[] }
export interface Def { _key: string; _type: string; href?: string; [k: string]: unknown }
export interface Block { _type: string; _key?: string; style?: string; listItem?: string; level?: number; markDefs?: Def[]; children?: (Span | Record<string, unknown>)[]; [k: string]: unknown }
export interface Node { tag: string; attrs?: Record<string, string>; children?: (Node | string)[] }

export const STYLES = ["normal", "h2", "h3", "blockquote"] as const;
const DECORATORS: Record<string, string> = { strong: "strong", em: "em", underline: "u" };
const TAG_OF: Record<string, string> = { normal: "p", h2: "h2", h3: "h3", blockquote: "blockquote" };

export const newKey = (): string => Array.from({ length: 12 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");

/** Une adresse de lien sûre, ou `null`. « www.exemple.fr » devient « https://www.exemple.fr ». */
export function safeHref(raw: string): string | null {
  const s = raw.trim();
  if (/[\s<>"\\\u0000-\u001f]/.test(s) || s.length > 1000) return null;
  if (/^(https?:\/\/[^/]|mailto:[^@]+@|tel:\+?\d|\/(?!\/)|#\w)/i.test(s) || s === "/") return s;
  if (/^[^@:/]+@[^@:/]+\.[a-z]{2,}$/i.test(s)) return `mailto:${s}`;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(s) ? `https://${s}` : null;
}

const isText = (b: Block): boolean => b._type === "block" && Array.isArray(b.children);
const isSpan = (c: unknown): c is Span => !!c && typeof c === "object" && (c as Span)._type === "span" && typeof (c as Span).text === "string";
const key = (x: unknown): string => String((x as { _key?: string })._key ?? "");

// ------------------------------------------------------------------------------------------------ vers l'arbre

function inline(b: Block, c: Span | Record<string, unknown>): Node | string {
  if (!isSpan(c)) return { tag: "span", attrs: { "data-inline": key(c) } };
  const lines = c.text.split("\n").flatMap((t, i): (Node | string)[] => (i ? [{ tag: "br" }, t] : [t])).filter((x) => x !== "");
  let wrapped: (Node | string)[] = lines;
  for (const m of [...(c.marks ?? [])].reverse()) {
    const inner = wrapped;
    if (DECORATORS[m]) {
      wrapped = [{ tag: DECORATORS[m], children: inner }];
      continue;
    }
    const def = b.markDefs?.find((d) => d._key === m);
    const href = def?._type === "link" && typeof def.href === "string" ? safeHref(def.href) : null;
    wrapped = [href ? { tag: "a", attrs: { "data-mark": m, href }, children: inner } : { tag: "span", attrs: { "data-mark": m }, children: inner }];
  }
  return wrapped.length === 1 ? wrapped[0] : { tag: "span", children: wrapped };
}

export function toTree(blocks: readonly Block[]): Node[] {
  const out: Node[] = [];
  for (const b of blocks) {
    if (!isText(b)) {
      out.push({ tag: "figure", attrs: { "data-block": key(b) } });
      continue;
    }
    const children = (b.children ?? []).map((c) => inline(b, c));
    const attrs: Record<string, string> = { "data-key": key(b) };
    const style = b.style ?? "normal";
    if (!TAG_OF[style] || (b.listItem && style !== "normal")) attrs["data-style"] = style;
    if (b.listItem) {
      const tag = b.listItem === "number" ? "ol" : "ul";
      if (b.listItem !== "number" && b.listItem !== "bullet") attrs["data-list"] = b.listItem;
      const li: Node = { tag: "li", attrs: { ...attrs, "data-level": String(b.level ?? 1) }, children };
      const last = out.at(-1);
      if (last?.tag === tag) last.children!.push(li);
      else out.push({ tag, children: [li] });
    } else out.push({ tag: TAG_OF[style] ?? "p", attrs, children });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ depuis l'arbre

type Run = { text: string; marks: string[] } | { object: Record<string, unknown> };
const BLOCK_TAGS = new Set(["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "ul", "ol", "li", "figure", "section", "article", "pre"]);

const merge = (runs: Run[]): Run[] => {
  const out: Run[] = [];
  for (const r of runs) {
    const last = out.at(-1);
    if ("text" in r && !r.text) continue;
    if (last && "text" in last && "text" in r && [...last.marks].sort().join() === [...r.marks].sort().join()) last.text += r.text;
    else out.push("text" in r ? { text: r.text, marks: [...r.marks] } : r);
  }
  return out;
};
const runsOf = (b: Block): Run[] => merge((b.children ?? []).map((c) => (isSpan(c) ? { text: c.text, marks: c.marks ?? [] } : { object: c })));
const sign = (runs: Run[]): string => JSON.stringify(runs.map((r) => ("text" in r ? [r.text.replace(/\u00a0/g, " "), [...r.marks].sort()] : key(r.object))));

export function fromTree(nodes: readonly (Node | string)[], original: readonly Block[]): Block[] {
  const byKey = new Map(original.map((b) => [key(b), b]));
  const objects = new Map(original.filter(isText).flatMap((b) => b.children!.filter((c) => !isSpan(c)).map((c) => [key(c), c as Record<string, unknown>] as const)));
  const defs = new Map(original.flatMap((b) => (b.markDefs ?? []).map((d) => [d._key, d] as const)));
  const used = new Set<string>();
  const out: Block[] = [];
  const take = (k: string | undefined): string => {
    const id = k && !used.has(k) ? k : newKey();
    used.add(id);
    return id;
  };

  const emit = (runs: Run[], a: { style: string; listItem?: string; level?: number; from?: string }, links: Map<string, Def>) => {
    const merged = merge(runs);
    const last = merged.at(-1);
    // le navigateur ajoute un saut de ligne invisible à la fin d'un bloc
    if (last && "text" in last && last.text.endsWith("\n")) {
      last.text = last.text.slice(0, -1);
      if (!last.text) merged.pop();
    }
    const was = a.from && !used.has(a.from) ? byKey.get(a.from) : undefined;
    if (was && isText(was) && (was.style ?? "normal") === a.style && was.listItem === a.listItem && (was.listItem ? (was.level ?? 1) === (a.level ?? 1) : true) && sign(runsOf(was)) === sign(merged)) {
      used.add(a.from!);
      out.push(was);
      return;
    }
    if (!merged.some((r) => "object" in r || r.text.trim())) return;
    const marks = new Set(merged.flatMap((r) => ("text" in r ? r.marks : [])));
    const { style: _s, listItem: _l, level: _v, children: _c, markDefs: _m, ...rest } = was ?? { _type: "block" };
    void [_s, _l, _v, _c, _m];
    out.push({
      ...rest, _type: "block", _key: take(a.from), style: a.style,
      ...(a.listItem ? { listItem: a.listItem, level: a.level ?? 1 } : {}),
      markDefs: [...marks].flatMap((m) => links.get(m) ?? defs.get(m) ?? []),
      children: merged.map((r) => ("text" in r ? { _type: "span", _key: newKey(), text: r.text, marks: r.marks } : r.object)) as Block["children"],
    });
  };

  const collect = (n: Node | string, marks: string[], links: Map<string, Def>): Run[] => {
    if (typeof n === "string") return [{ text: n.replace(/[\u200b\ufeff]/g, ""), marks }];
    const at = n.attrs ?? {};
    if (n.tag === "br") return [{ text: "\n", marks }];
    if (at["data-inline"] !== undefined) return objects.has(at["data-inline"]) ? [{ object: objects.get(at["data-inline"])! }] : [];
    const add = (m: string) => (marks.includes(m) ? marks : [...marks, m]);
    let next = marks;
    if (n.tag === "strong" || n.tag === "b") next = add("strong");
    else if (n.tag === "em" || n.tag === "i") next = add("em");
    else if (n.tag === "u") next = add("underline");
    else if (n.tag === "a") {
      const href = safeHref(at.href ?? "");
      const old = at["data-mark"] ? defs.get(at["data-mark"]) : undefined;
      if (old && (old.href === at.href || safeHref(String(old.href ?? "")) === href)) next = add(old._key);
      else if (href) {
        const same = [...links.values()].find((d) => d.href === href);
        const def: Def = same ?? { ...(old ?? { _type: "link" }), _key: newKey(), href };
        links.set(def._key, def);
        next = add(def._key);
      }
    } else if (at["data-mark"]) next = add(at["data-mark"]);
    return (n.children ?? []).flatMap((c) => collect(c, next, links));
  };

  const walk = (list: readonly (Node | string)[], ctx: { listItem?: string; level: number }) => {
    let loose: (Node | string)[] = [];
    const flush = () => {
      if (!loose.length) return;
      const links = new Map<string, Def>();
      emit(loose.flatMap((c) => collect(c, [], links)), { style: "normal" }, links);
      loose = [];
    };
    for (const n of list) {
      if (typeof n === "string" || !BLOCK_TAGS.has(n.tag)) {
        // un retour à la ligne entre deux blocs n'est pas du texte
        if (typeof n !== "string" || n.trim() || loose.length) loose.push(n);
        continue;
      }
      flush();
      const at = n.attrs ?? {};
      if (n.tag === "figure") {
        const b = byKey.get(at["data-block"] ?? "");
        if (b && !used.has(key(b))) {
          used.add(key(b));
          out.push(b);
        }
      } else if (n.tag === "ul" || n.tag === "ol") walk(n.children ?? [], { listItem: n.tag === "ol" ? "number" : "bullet", level: ctx.level + 1 });
      else {
        const kids = n.children ?? [];
        const nested = (c: Node | string) => typeof c !== "string" && BLOCK_TAGS.has(c.tag);
        const style = at["data-style"] ?? (n.tag === "blockquote" ? "blockquote" : n.tag === "h1" || n.tag === "h2" ? "h2" : /^h[3-6]$/.test(n.tag) ? "h3" : "normal");
        const own = kids.filter((c) => !nested(c));
        if (own.length || !kids.length) {
          const links = new Map<string, Def>();
          const item = n.tag === "li" ? { listItem: at["data-list"] ?? ctx.listItem ?? "bullet", level: Number(at["data-level"]) || Math.max(1, ctx.level) } : {};
          emit(own.flatMap((c) => collect(c, [], links)), { style, ...item, from: at["data-key"] }, links);
        }
        walk(kids.filter(nested), ctx);
      }
    }
    flush();
  };
  walk(nodes, { level: 0 });
  return out;
}

// ------------------------------------------------------------------------------------------------ titres

/** Un titre du site : une ligne par retour à la ligne, et les mots entre _tirets bas_ en italique. */
export const titleToBlocks = (s: string): Block[] =>
  s.split("\n").map((line, i) => ({
    _type: "block", _key: `t${i}`, style: "normal", markDefs: [],
    children: line.split(/(_[^_]+_)/).filter(Boolean).map((t): Span => (/^_[^_]+_$/.test(t) ? { _type: "span", text: t.slice(1, -1), marks: ["em"] } : { _type: "span", text: t, marks: [] })),
  }));
export const blocksToTitle = (blocks: readonly Block[]): string =>
  blocks.map((b) => runsOf(b).map((r) => {
    if (!("text" in r)) return "";
    // le site cherche les tirets ligne par ligne, et une espace collée au tiret sortirait de l'italique
    return r.marks.includes("em") ? r.text.split("\n").map((t) => t.replace(/_/g, "").replace(/^(\s*)(.*?)(\s*)$/, (_, a: string, mot: string, z: string) => (mot ? `${a}_${mot}_${z}` : a + z))).join("\n") : r.text;
  }).join("")).join("\n");

// ------------------------------------------------------------------------------------------------ contrôle et lecture

/** Le texte seul, un bloc par ligne. */
export const plainText = (blocks: unknown): string =>
  Array.isArray(blocks) ? (blocks as Block[]).map((b) => (isText(b) ? b.children!.map((c) => (isSpan(c) ? c.text : "")).join("") : "")).filter(Boolean).join("\n") : "";

/**
 * Vérifie un texte venu de l'écran. Ce que le hub ne sait pas écrire (photo, style inconnu) n'est accepté que s'il était déjà là.
 * Rend `null` si quelque chose n'est pas permis.
 */
export function checkRich(value: unknown, previous: unknown): Block[] | null {
  if (!Array.isArray(value) || value.length > 600) return null;
  const prev = (Array.isArray(previous) ? previous : []) as Block[];
  const known = new Set(prev.map((b) => JSON.stringify(b)));
  const objects = new Set(prev.flatMap((b) => (b.children ?? []).filter((c) => !isSpan(c)).map((c) => JSON.stringify(c))));
  const styles = new Set<string>([...STYLES, ...prev.map((b) => b.style ?? "normal")]);
  const lists = new Set<string>(["bullet", "number", ...prev.flatMap((b) => b.listItem ?? [])]);
  const defs = new Map(prev.flatMap((b) => (b.markDefs ?? []).map((d) => [d._key, JSON.stringify(d)] as const)));
  const oldMarks = new Set(prev.flatMap((b) => (b.children ?? []).flatMap((c) => (isSpan(c) ? (c.marks ?? []) : []))));
  for (const b of value as Block[]) {
    if (!b || typeof b !== "object") return null;
    if (known.has(JSON.stringify(b))) continue;
    if (!isText(b) || typeof b._key !== "string" || !styles.has(b.style ?? "normal") || (b.listItem !== undefined && !lists.has(b.listItem))) return null;
    if (b.level !== undefined && !(Number.isInteger(b.level) && b.level >= 1 && b.level <= 10)) return null;
    const mine = new Set<string>();
    for (const d of b.markDefs ?? []) {
      if (!d || typeof d._key !== "string") return null;
      if (defs.get(d._key) !== JSON.stringify(d) && !(d._type === "link" && typeof d.href === "string" && safeHref(d.href) === d.href)) return null;
      mine.add(d._key);
    }
    for (const c of b.children!) {
      if (!isSpan(c)) {
        if (!objects.has(JSON.stringify(c))) return null;
      } else if (c.text.length > 20_000 || (c.marks ?? []).some((m) => !DECORATORS[m] && !mine.has(m) && !oldMarks.has(m))) return null;
    }
  }
  return value as Block[];
}
