"use client";

import { useId, useState } from "react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ActionButton, Choice } from "@/components/kit";
import { useSave } from "@/lib/save";
import { longDay } from "@shared/dates";
import type { RequestData } from "./request-view";
import { SendBar, type Way } from "./send-bar";
import { readyReplies } from "./templates";

/** Brouillons gardés tant que l'application est ouverte : passer d'une demande à l'autre n'efface rien. */
const drafts = new Map<string, string>();

export function Composer({ data, date }: { data: RequestData; date: "libre" | "option" | "prise" | "inconnue" }) {
  const id = useId();
  const r = data.request;
  const [mode, setMode] = useState<"reponse" | "note">("reponse");
  const key = `${mode}:${r._id}`;
  const [text, setText] = useState(() => drafts.get(key) ?? "");
  const reply = useSave(api.requests.reply);
  const note = useSave(api.requests.note);
  const write = (t: string) => {
    setText(t);
    if (t) drafts.set(key, t);
    else drafts.delete(key);
  };
  const change = (m: "reponse" | "note") => {
    setMode(m);
    setText(drafts.get(`${m}:${r._id}`) ?? "");
  };
  const send = async (way: Way, done: string) => {
    if (reply.pending) return;
    if ((await reply.run({ id: r._id, body: text, way }, done)) !== undefined) write("");
  };
  const save = async () => {
    if ((await note.run({ id: r._id, body: text }, "Note ajoutée.")) !== undefined) write("");
  };
  const ready = readyReplies(r, data.sign, date);
  const use = (t: string) => {
    const before = text;
    write(t);
    if (before.trim() && !ready.some((x) => x.text === before)) toast("Votre texte a été remplacé.", { duration: 9000, action: { label: "Annuler", onClick: () => write(before) } });
  };
  return (
    <div className="flex flex-col gap-3 border-t px-5 py-5 sm:px-6">
      <Choice label="Écrire" value={mode} onChange={change} options={[{ value: "reponse", label: "Répondre" }, { value: "note", label: "Note interne" }]} />
      {mode === "reponse" ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Réponses prêtes</span>
          {ready.map((t) => <Button key={t.label} type="button" variant="outline" className="h-auto min-h-10 whitespace-normal" onClick={() => use(t.text)}>{t.label}</Button>)}
        </div>
      ) : null}
      <label htmlFor={id} className="sr-only">{mode === "reponse" ? "Votre réponse" : "Votre note"}</label>
      <Textarea id={id} value={text} onChange={(e) => write(e.target.value)} maxLength={8000} placeholder={mode === "reponse" ? "Écrire une réponse" : "Visible seulement par votre équipe"} className="max-h-96 min-h-28 bg-background" />
      {mode === "reponse" ? (
        <SendBar to={r} mailReady={data.mailReady} subject={r.eventDate ? `Votre événement du ${longDay(r.eventDate)}` : `Votre demande à ${data.sign.company}`} text={text} noun="Réponse" label="Envoyer" pending={reply.pending} onSend={(way, done) => void send(way, done)} />
      ) : (
        <ActionButton className="self-end" pending={note.pending} disabled={!text.trim()} onClick={() => void save()}>Ajouter la note</ActionButton>
      )}
    </div>
  );
}
