"use client";

import { useEffect, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { CircleCheckIcon, ExternalLinkIcon, HistoryIcon, RotateCcwIcon, SendIcon, TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@convex/_generated/api";
import type { Published } from "@convex/site";
import { collectionOf, findField } from "@convex/model/siteFields";
import { bare, getPath, pack, type SiteDoc } from "@convex/model/siteModel";
import { ActionButton, Confirm, EmptyState, Panel, Rows } from "@/components/kit";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { plural, useAddress } from "@/features/catalog/pieces";
import { errorText, useSave } from "@/lib/save";
import { momentLabel } from "@shared/dates";
import { listed, nameOf, pageFor, useSite, type DraftRow } from "./data";
import { Compare, SideNames, WholeDoc } from "./values";

const parse = (s: string): unknown => JSON.parse(s) as unknown;
type Line = Pick<DraftRow, "path" | "label" | "before" | "after">;

function Change({ docType, line }: { docType: string; line: Line }) {
  const [before, after] = [parse(line.before), parse(line.after)];
  if (line.path === "") return <WholeDoc doc={(after ?? before) as SiteDoc} docType={docType} />;
  const hit = findField(docType, line.path);
  if (line.path.endsWith(".enabled")) return <p>{after === false ? "Cette partie ne sera plus affichée." : "Cette partie sera de nouveau affichée."}</p>;
  return hit ? <Compare field={hit.field} before={before} after={after} /> : <p className="text-muted-foreground">Ajustement fait automatiquement.</p>;
}
const kindOf = (d: Line): { label: string; variant: "success" | "danger" | "neutral" } => (d.path !== "" ? { label: "Modifié", variant: "neutral" } : d.before === "null" ? { label: "Ajouté", variant: "success" } : d.after === "null" ? { label: "Retiré", variant: "danger" } : { label: "Modifié", variant: "neutral" });

/** Barre toujours visible quand des modifications attendent. */
export function PublishBar() {
  const { groups, admin } = useSite();
  const at = useAddress();
  if (!groups.length) return null;
  return (
    <div role="status" className="sticky top-[4.5rem] z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-accent px-4 py-3 text-accent-foreground shadow-md ring-1 ring-primary/20">
      <p className="font-medium">{plural(groups.length, "modification")} à mettre en ligne</p>
      <Button onClick={() => at.set({ vue: "modifications", partie: null, fiche: null })}><SendIcon data-icon="inline-start" />{admin ? "Relire et mettre en ligne" : "Relire"}</Button>
    </div>
  );
}

export function ReviewPanel({ onClose }: { onClose: () => void }) {
  const site = useSite();
  const { groups, stale, admin, reload, reloading } = site;
  const publish = useAction(api.site.publish);
  const drop = useSave(api.site.drop);
  const keep = useSave(api.site.keepMine);
  const [asking, setAsking] = useState<"envoi" | "abandon" | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<Published, { state: "fait" }> | null>(null);
  const [late, setLate] = useState(false);
  // relire le site à l'ouverture montre tout de suite ce qui a changé entre-temps
  useEffect(() => {
    toast.dismiss();
    void reload();
  }, [reload]);
  const send = async () => {
    setSending(true);
    setError(null);
    setLate(false);
    try {
      const r = await publish({ drafts: site.drafts.map((d) => ({ id: d._id, updatedAt: d.updatedAt })) });
      if (r.state === "fait") setDone(r);
      else setLate(true);
    } catch (e) {
      setError(errorText(e));
    }
    await reload();
    setSending(false);
  };
  const blocked = stale.size > 0;
  const n = plural(groups.length, "modification");

  if (done && !groups.length)
    return (
      <Panel open wide onClose={onClose} title="C'est en ligne" footer={<Button variant="outline" onClick={onClose}>Fermer</Button>}>
        <EmptyState
          icon={CircleCheckIcon} title={`${plural(done.count, "modification")} en ligne`}
          text={done.seen === "vu" ? "Le site est à jour. Les visiteurs voient déjà le nouveau contenu." : done.seen === "à voir" ? "Tout est bien enregistré. Ouvrez la page pour voir le résultat." : done.seen === "pas encore" ? "Tout est bien enregistré. Le site peut demander une minute avant de montrer le nouveau contenu." : "Tout est bien enregistré. La page n'a pas pu être vérifiée d'ici : ouvrez-la pour voir le résultat."}
          action={site.url ? <Button asChild><a href={`${site.url}${done.path}`} target="_blank" rel="noreferrer"><ExternalLinkIcon data-icon="inline-start" />Voir la page</a></Button> : undefined}
        />
      </Panel>
    );
  return (
    <>
      <Panel
        open wide onClose={() => !sending && onClose()} title="À mettre en ligne" description={groups.length ? admin ? "Le site ne change pas tant que vous n'avez pas confirmé." : "Le site ne change pas tant que l'administratrice n'a pas confirmé." : undefined}
        footer={
          groups.length ? (
            <>
              <Button variant="ghost" className="mr-auto max-sm:px-2" disabled={sending} onClick={() => setAsking("abandon")}>Tout abandonner</Button>
              {admin ? <ActionButton icon={SendIcon} pending={sending} disabled={blocked || reloading} onClick={() => setAsking("envoi")}>{sending ? "Mise en ligne" : `Mettre en ligne (${groups.length})`}</ActionButton> : <p className="max-w-80 text-right text-muted-foreground">{blocked ? "Choisissez d'abord la version à garder." : "Tout est prêt. L'administratrice du hub pourra relire et mettre en ligne."}</p>}
            </>
          ) : undefined
        }
      >
        {error ? <Alert variant="danger"><TriangleAlertIcon /><AlertTitle>La mise en ligne n&apos;a pas abouti</AlertTitle><AlertDescription>{error}</AlertDescription></Alert> : null}
        {blocked || late ? (
          <Alert variant="warning">
            <TriangleAlertIcon />
            <AlertTitle>Le site a changé entre-temps</AlertTitle>
            <AlertDescription>{blocked ? "Rien n'a été remplacé. Pour chaque texte signalé ci-dessous, choisissez la version à garder." : "Rien n'a été remplacé. Relisez la liste, puis recommencez."}</AlertDescription>
          </Alert>
        ) : null}
        {groups.length ? (
          <ul className="flex flex-col divide-y">
            {groups.map((g) => {
              const d = g[0];
              const order = d.path === "order";
              const c = collectionOf(d.docType);
              const old = g.filter((x) => stale.has(x._id));
              const now = d.path === "" ? site.live.get(d.docId) : getPath(site.live.get(d.docId), d.path);
              const kind = kindOf(d);
              return (
                <li key={d._id} className="flex flex-col gap-3 py-6 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                    <div className="min-w-0">
                      <h3 className="font-semibold">{order ? `Ordre des ${c?.many}` : d.docLabel}</h3>
                      <p className="text-muted-foreground">{order ? pageFor(d.docType)?.name : d.path === "" ? pageFor(d.docType)?.name : d.label}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {d.path === "" ? <Badge variant={kind.variant}>{kind.label}</Badge> : null}
                      {old.length ? null : <Button variant="outline" disabled={sending || drop.pending} onClick={() => void drop.run({ ids: g.map((x) => x._id) }, "Modification abandonnée.")}>Abandonner</Button>}
                    </div>
                  </div>
                  {old.length ? (
                    <div className="flex flex-col gap-3 rounded-lg bg-tone-amber-soft p-4">
                      <p className="font-medium text-tone-amber">{now === undefined || (now === null && d.path === "") ? "Ce contenu a été retiré du site depuis." : "Ce contenu a changé sur le site depuis. Voici ce qui est en ligne et votre version :"}</p>
                      {d.path !== "" && !order ? <SideNames value={["En ligne", "Votre version"]}><Change docType={d.docType} line={{ ...d, before: pack(now) }} /></SideNames> : null}
                      <div className="flex flex-wrap gap-2">
                        {d.path === "" && now === undefined ? null : <Button disabled={keep.pending} onClick={() => void Promise.all(old.map((x) => keep.run({ id: x._id, before: pack(x.path === "" ? bare(site.live.get(x.docId)!) : getPath(site.live.get(x.docId), x.path)) }, x === old[0] ? "Votre version est gardée." : undefined)))}>Garder ma version</Button>}
                        <Button variant="outline" className="bg-card" disabled={drop.pending} onClick={() => void drop.run({ ids: g.map((x) => x._id) }, "La version en ligne est gardée.")}>Garder celle du site</Button>
                      </div>
                    </div>
                  ) : order ? (
                    <ol className="list-decimal pl-6">{listed(site.next, d.docType).filter((x) => g.some((y) => y.docId === x._id)).map((x) => <li key={x._id}>{nameOf(site.next, x._id)}</li>)}</ol>
                  ) : <Change docType={d.docType} line={d} />}
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={CircleCheckIcon} title="Votre site est à jour" text="Aucune modification n'attend d'être mise en ligne." action={<Button variant="outline" onClick={onClose}>Fermer</Button>} />}
      </Panel>
      <Confirm open={asking === "envoi"} onOpenChange={() => setAsking(null)} title={`Mettre ${n} en ligne ?`} text="Les visiteurs du site verront le nouveau contenu tout de suite. L'historique permet de revenir en arrière." confirm="Mettre en ligne" onConfirm={() => void send()} />
      <Confirm open={asking === "abandon"} onOpenChange={() => setAsking(null)} title={`Abandonner ${n} ?`} text="Le site reste comme il est aujourd'hui." confirm="Tout abandonner" danger onConfirm={() => void drop.run({}, "Modifications abandonnées.")} />
    </>
  );
}

export function HistoryPanel({ onClose }: { onClose: () => void }) {
  const site = useSite();
  const rows = useQuery(api.site.history, {});
  const restore = useSave(api.site.restore);
  const at = useAddress();
  const back = async (r: NonNullable<typeof rows>[number]) => {
    const live = site.live.get(r.docId);
    const current = r.changes.map((c) => ({ path: c.path, value: pack(c.path === "" ? live && bare(live) : getPath(live, c.path)) }));
    if (await restore.run({ id: r._id, current }, "La version d'avant est prête. Il reste à la mettre en ligne.")) at.set({ vue: "modifications" }, "replace");
  };
  return (
    <Panel open wide onClose={onClose} title="Historique" description="Chaque mise en ligne faite depuis le hub, la plus récente en premier.">
      {!rows ? <Rows n={4} className="p-0" /> : !rows.length ? <EmptyState icon={HistoryIcon} title="Aucune mise en ligne pour le moment" text="Vos prochaines mises en ligne seront gardées ici, avec la possibilité de revenir en arrière." /> : (
        <ul className="flex flex-col divide-y">
          {rows.map((r) => (
            <li key={r._id} className="py-4 first:pt-0 last:pb-0">
              <Collapsible>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold">{r.docLabel}</h3>
                    <p className="text-muted-foreground">{momentLabel(r.at)}{r.by ? `, par ${r.by}` : ""}</p>
                    <p className="line-clamp-2">{r.changes.map((c) => c.label).join(" ; ")}</p>
                    {r.revertedAt ? <Badge variant="neutral" className="mt-1.5">Remis comme avant</Badge> : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <CollapsibleTrigger asChild><Button variant="ghost" aria-label={`Voir le détail, ${r.docLabel}`}>Voir le détail</Button></CollapsibleTrigger>
                    {r.docType ? <ActionButton variant="outline" icon={RotateCcwIcon} disabled={restore.pending} onClick={() => void back(r)}>Remettre comme avant</ActionButton> : null}
                  </div>
                </div>
                <CollapsibleContent className="flex flex-col gap-4 pt-4">
                  {r.changes.map((c) => <div key={c.path} className="flex flex-col gap-2">{c.path ? <p className="text-muted-foreground">{c.label}</p> : null}<Change docType={r.docType ?? ""} line={c} /></div>)}
                </CollapsibleContent>
              </Collapsible>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
