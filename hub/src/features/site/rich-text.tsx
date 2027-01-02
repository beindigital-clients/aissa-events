"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { BoldIcon, Heading2Icon, Heading3Icon, ItalicIcon, LinkIcon, ListIcon, ListOrderedIcon, PilcrowIcon, UnlinkIcon } from "lucide-react";
import { fromTree, safeHref, toTree, type Block, type Node as Tree } from "@convex/model/siteRich";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Construit l'éditeur élément par élément : aucun HTML en texte n'est interprété. */
function build(n: Tree | string, named: (key: string) => string): globalThis.Node {
  if (typeof n === "string") return document.createTextNode(n);
  const el = document.createElement(n.tag);
  for (const [k, v] of Object.entries(n.attrs ?? {})) el.setAttribute(k, v);
  const island = n.attrs?.["data-block"] ?? n.attrs?.["data-inline"];
  if (island !== undefined) {
    el.contentEditable = "false";
    el.textContent = n.attrs?.["data-block"] !== undefined ? named(island) : "•";
    return el;
  }
  el.append(...(n.children ?? []).map((c) => build(c, named)));
  if (!el.hasChildNodes() && n.tag !== "br") el.append(document.createElement("br"));
  return el;
}
function read(el: globalThis.Node): (Tree | string)[] {
  return [...el.childNodes].flatMap((c): (Tree | string)[] => {
    if (c instanceof Text) return [c.data];
    if (!(c instanceof HTMLElement)) return [];
    const attrs = Object.fromEntries([...c.attributes].filter((a) => a.name.startsWith("data-") || a.name === "href").map((a) => [a.name, a.value]));
    return [{ tag: c.tagName.toLowerCase(), attrs, children: c.isContentEditable || attrs["data-block"] === undefined ? read(c) : [] }];
  });
}

const run = (command: string, value?: string) => document.execCommand(command, false, value);
type Active = { bold: boolean; italic: boolean; link: boolean; block: string };
const IDLE: Active = { bold: false, italic: false, link: false, block: "p" };

const Tool = ({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: ReactNode }) => (
  <Button type="button" variant="ghost" size="icon" aria-label={label} title={label} aria-pressed={on} onMouseDown={(e) => e.preventDefault()} onClick={onClick} className={cn(on && "bg-accent text-accent-foreground hover:bg-accent")}>{children}</Button>
);

/**
 * Texte mis en forme. `simple` : un titre, où seul l'italique existe. Ce qui n'est pas touché, et ce que le hub ne sait pas modifier
 * (une photo dans un article), revient exactement comme avant : voir `siteRich`.
 */
export function RichText({ id, labelledBy, describedBy, start, onChange, simple, invalid }: { id: string; labelledBy: string; describedBy?: string; start: Block[]; onChange: (v: Block[]) => void; simple?: boolean; invalid?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [first] = useState(start);
  const [active, setActive] = useState(IDLE);
  const [linking, setLinking] = useState<{ range: Range; href: string; error?: string } | null>(null);
  const [tip, setTip] = useState("");

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const named = (key: string) => {
      const b = first.find((x) => x._key === key);
      return b?._type === "imageWithAlt" ? `Photo : ${String(b.alt ?? "sans description")}` : "Élément gardé tel quel";
    };
    const tree = toTree(first);
    el.replaceChildren(...(tree.length ? tree : [{ tag: "p" }]).map((n) => build(n, named)));
    run("defaultParagraphSeparator", "p");
    const follow = () => {
      const s = document.getSelection();
      const at = s?.anchorNode;
      if (!at || !el.contains(at)) return;
      const from = at instanceof Element ? at : at.parentElement;
      const block = from?.closest("h2,h3,li,blockquote,p");
      setActive({ bold: document.queryCommandState("bold"), italic: document.queryCommandState("italic"), link: !!from?.closest("a"), block: block?.tagName === "LI" ? (block.closest("ol,ul")?.tagName.toLowerCase() ?? "ul") : (block?.tagName.toLowerCase() ?? "p") });
      setTip("");
    };
    document.addEventListener("selectionchange", follow);
    return () => document.removeEventListener("selectionchange", follow);
  }, [first]);

  const changed = () => root.current && onChange(fromTree(read(root.current), first));
  const act = (command: string, value?: string) => {
    root.current?.focus();
    run(command, value);
    changed();
  };
  const block = (tag: string) => {
    if (active.block === "ul") act("insertUnorderedList");
    if (active.block === "ol") act("insertOrderedList");
    act("formatBlock", `<${active.block === tag ? "p" : tag}>`);
  };
  const italic = () => {
    const s = document.getSelection();
    if (simple && (!s || s.isCollapsed || !root.current?.contains(s.anchorNode))) return setTip("Sélectionnez d'abord les mots à mettre en italique.");
    act("italic");
  };
  const askLink = () => {
    const s = document.getSelection();
    if (!s?.rangeCount || !root.current?.contains(s.anchorNode)) return setTip("Sélectionnez d'abord les mots du lien.");
    const inside = (s.anchorNode instanceof Element ? s.anchorNode : s.anchorNode?.parentElement)?.closest("a");
    const range = s.getRangeAt(0).cloneRange();
    if (s.isCollapsed) {
      if (!inside) return setTip("Sélectionnez d'abord les mots du lien.");
      range.selectNodeContents(inside);
    }
    setLinking({ range, href: inside?.getAttribute("href") ?? "" });
  };
  const putLink = () => {
    if (!linking) return;
    const href = safeHref(linking.href);
    if (!href) return setLinking({ ...linking, error: "Écrivez une adresse comme « www.exemple.fr »." });
    root.current?.focus();
    const s = document.getSelection();
    s?.removeAllRanges();
    s?.addRange(linking.range);
    run("createLink", href);
    setLinking(null);
    changed();
  };
  const paste = (text: string) => {
    text.replace(/\r/g, "").split(/\n+/).filter((l, i, all) => l.trim() || all.length === 1).forEach((line, i) => {
      if (i) run("insertParagraph");
      run("insertText", line);
    });
    changed();
  };
  const keys = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === "u" || (simple && k === "b"))) e.preventDefault();
  };

  return (
    <div className="flex flex-col gap-2">
      <div className={cn("rounded-lg border border-input bg-card focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50", invalid && "border-destructive")}>
        <div role="toolbar" aria-label="Mise en forme" aria-controls={id} className="flex flex-wrap gap-0.5 border-b p-1">
          {simple ? (
            <Button type="button" variant="ghost" aria-pressed={active.italic} onMouseDown={(e) => e.preventDefault()} onClick={italic} className={cn(active.italic && "bg-accent text-accent-foreground")}><ItalicIcon data-icon="inline-start" />Mettre en italique</Button>
          ) : (
            <>
              <Tool label="Texte normal" on={active.block === "p"} onClick={() => block("p")}><PilcrowIcon /></Tool>
              <Tool label="Grand titre" on={active.block === "h2"} onClick={() => block("h2")}><Heading2Icon /></Tool>
              <Tool label="Petit titre" on={active.block === "h3"} onClick={() => block("h3")}><Heading3Icon /></Tool>
              <Tool label="Gras" on={active.bold} onClick={() => act("bold")}><BoldIcon /></Tool>
              <Tool label="Italique" on={active.italic} onClick={italic}><ItalicIcon /></Tool>
              <Tool label="Liste à puces" on={active.block === "ul"} onClick={() => act("insertUnorderedList")}><ListIcon /></Tool>
              <Tool label="Liste numérotée" on={active.block === "ol"} onClick={() => act("insertOrderedList")}><ListOrderedIcon /></Tool>
              <Tool label="Lien" on={active.link} onClick={askLink}><LinkIcon /></Tool>
            </>
          )}
        </div>
        {linking ? (
          <div className="flex flex-col gap-2 border-b bg-muted/50 p-3">
            <label htmlFor={`${id}-lien`} className="font-medium">Adresse du lien</label>
            <div className="flex flex-wrap gap-2">
              <Input
                id={`${id}-lien`} autoFocus value={linking.href} placeholder="www.exemple.fr" aria-invalid={!!linking.error} className="min-w-48 flex-1 bg-card"
                onChange={(e) => setLinking({ ...linking, href: e.target.value, error: undefined })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    putLink();
                  }
                }}
              />
              <Button type="button" onClick={putLink}>Poser le lien</Button>
              {active.link ? <Button type="button" variant="outline" onClick={() => { root.current?.focus(); const s = document.getSelection(); s?.removeAllRanges(); s?.addRange(linking.range); run("unlink"); setLinking(null); changed(); }}><UnlinkIcon data-icon="inline-start" />Retirer le lien</Button> : null}
              <Button type="button" variant="ghost" onClick={() => setLinking(null)}>Fermer</Button>
            </div>
            {linking.error ? <p role="alert" className="text-destructive">{linking.error}</p> : null}
          </div>
        ) : null}
        <div
          ref={root} id={id} role="textbox" aria-multiline aria-labelledby={labelledBy} aria-describedby={describedBy} aria-invalid={invalid || undefined} contentEditable suppressContentEditableWarning tabIndex={0} lang="fr" spellCheck
          onInput={changed} onKeyDown={keys} onDrop={(e) => e.preventDefault()}
          onPaste={(e) => {
            e.preventDefault();
            paste(e.clipboardData.getData("text/plain"));
          }}
          className={cn(
            "flex flex-col px-3.5 py-3 text-base outline-none md:text-sm [&_a]:text-primary [&_a]:underline [&_:is(em,i)]:[font-synthesis:style] [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_figure]:my-1 [&_figure]:rounded-md [&_figure]:bg-muted [&_figure]:px-3 [&_figure]:py-2 [&_figure]:text-muted-foreground [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6",
            simple ? "[&_:is(em,i)]:text-primary min-h-16 font-serif text-lg! leading-snug" : "max-h-[26rem] min-h-40 gap-2.5 overflow-y-auto leading-relaxed",
          )}
        />
      </div>
      {tip ? <p role="status" className="text-tone-amber">{tip}</p> : null}
    </div>
  );
}
