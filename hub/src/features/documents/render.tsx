/** Fabrication des PDF, dans le navigateur. Chargé à la demande par `download.tsx`. Les polices et le logo sont dans `public/documents`. */
import { Document, Font, Image, Page, StyleSheet, Text, View, pdf } from "@react-pdf/renderer";
import type { ReactElement, ReactNode } from "react";
import { includesText, lineTotal, linesTotal } from "@shared/catalog";
import { capital, dayInParis, frenchTime, longDay, timeInParis, type Day } from "@shared/dates";
import { PAY_METHODS } from "@shared/labels";
import { formatCents, formatQty, share, toHt, vatOf, type Vat } from "@shared/money";
import type { AvenantData, CommandeData, DevisData, DocClient, DocCompany, DocEvent, DocLine, DocSignature, DocumentData, DocumentKind, FactureData } from "./types";

const PLUM = "#4b2a5e";
const INK = "#1b141f";
const SOFT = "#5d5463";
const LINE = "#ddd6da";

let base = "/documents";
let ready = false;
/** `dir` : dossier des polices, pour les essais hors navigateur. */
export function prepare(dir?: string): void {
  if (ready) return;
  ready = true;
  if (dir) base = dir;
  Font.register({ family: "Geist", fonts: [{ src: `${base}/geist-400.ttf` }, { src: `${base}/geist-600.ttf`, fontWeight: 600 }] });
  Font.register({ family: "Fraunces", src: `${base}/fraunces-400.ttf` });
  // le français ne se coupe pas au hasard : un mot entier passe à la ligne
  Font.registerHyphenationCallback((w) => (w.length > 34 ? (w.match(/.{1,30}/g) ?? [w]) : [w]));
}

const s = StyleSheet.create({
  page: { fontFamily: "Geist", fontSize: 9.5, lineHeight: 1.45, color: INK, paddingTop: 44, paddingBottom: 66, paddingHorizontal: 48 },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 26 },
  logo: { width: 138, height: 42.3, marginLeft: -4 },
  title: { fontFamily: "Fraunces", fontSize: 21, lineHeight: 1.2, textAlign: "right" },
  soft: { color: SOFT },
  bold: { fontWeight: 600 },
  label: { color: SOFT, fontSize: 8.5, marginBottom: 3 },
  parties: { flexDirection: "row", gap: 28, marginBottom: 22 },
  party: { flex: 1 },
  h2: { fontSize: 11.5, fontWeight: 600, marginBottom: 7 },
  head: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: INK, paddingBottom: 5, color: SOFT, fontSize: 8.5 },
  row: { flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: LINE, paddingVertical: 7 },
  name: { flex: 1, paddingRight: 14 },
  num: { width: 78, textAlign: "right" },
  qty: { width: 76, textAlign: "right" },
  totals: { width: 250, marginLeft: "auto", marginTop: 12 },
  total: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2.5 },
  grand: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", borderTopWidth: 1, borderTopColor: INK, marginTop: 5, paddingTop: 7, fontSize: 12.5, fontWeight: 600 },
  block: { marginTop: 22 },
  sign: { borderWidth: 0.8, borderColor: LINE, borderRadius: 4, padding: 12, minHeight: 92 },
  footer: { position: "absolute", left: 48, right: 48, top: 792, borderTopWidth: 0.6, borderTopColor: LINE, paddingTop: 7, flexDirection: "row", justifyContent: "space-between", gap: 20, fontSize: 7.5, color: SOFT },
  draft: { color: PLUM, fontWeight: 600, textAlign: "right" },
});

// ------------------------------------------------------------------------------------------------ texte

/** Espaces fines et signes absents des polices embarquées : remplacés, jamais affichés en carré. */
const safe = (t: string): string => t.replace(/[\u202f\u2009]/g, "\u00a0").replace(/[\u200b-\u200f\u2028\u2029\ufe0f]/g, "").replace(/\p{Extended_Pictographic}/gu, "");
const T = ({ children, style }: { children: string | number | (string | number | false | undefined)[]; style?: unknown }) => <Text style={style as never}>{safe([children].flat().filter((x) => x !== false && x !== undefined).join(""))}</Text>;
const euros = (cents: number, sign = false): string => formatCents(cents, { decimals: true, sign });
const on = (d: Day): string => longDay(d).replace(/^\S+ /, "");
const percent = (bp: number): string => `${formatQty(bp / 100)}\u00a0%`;
const plural = (unit: string | undefined, qty: number): string => (!unit ? "" : qty < 2 || /\d|s$|x$/.test(unit) ? unit : unit.includes(" ") ? unit : `${unit}s`);

const NO_VAT = "TVA non applicable, art. 293 B du CGI";

const when = (e: DocEvent): string => `${capital(longDay(e.date))}${e.startTime && e.endTime ? `, de ${frenchTime(e.startTime)} à ${frenchTime(e.endTime)}` : ""}`;
const where = (e: DocEvent, c: DocCompany): string => (e.venue === "exterieur" ? (e.venueAddress ?? "Lieu à préciser") : `Espace Events, ${c.address}, ${c.postalCode} ${c.city}`);

// ------------------------------------------------------------------------------------------------ pièces communes

const legal = (c: DocCompany, vat?: Vat): string => [[c.companyName, c.legalForm].filter(Boolean).join(", "), `${c.address}, ${c.postalCode} ${c.city}`, c.siret && `SIRET ${c.siret}`, vat?.mode !== "franchise" && c.vatNumber && `TVA ${c.vatNumber.replaceAll(" ", "\u00a0")}`].filter(Boolean).join("  ·  ");

function Sheet({ title, number, lines, company, vat, children, note }: { title: string; number?: string; lines: string[]; company: DocCompany; vat?: Vat; children: ReactNode; note?: string }) {
  return (
    <Document title={`${title}${number ? ` ${number}` : ""}`} author={company.companyName} language="fr">
      <Page size="A4" style={s.page}>
        <View style={s.top}>
          {/* eslint-disable-next-line jsx-a11y/alt-text -- image d'un PDF, sans attribut alt */}
          <Image src={`${base}/logo.png`} style={s.logo} />
          <View style={{ alignItems: "flex-end" }}>
            <T style={s.title}>{number ? `${title} ${number}` : title}</T>
            {lines.map((l) => <T key={l} style={[s.soft, { textAlign: "right" }]}>{l}</T>)}
            {note ? <T style={s.draft}>{note}</T> : null}
          </View>
        </View>
        {children}
        <View style={s.footer} fixed>
          <T style={{ flex: 1 }}>{legal(company, vat)}</T>
          <Text style={{ width: 105, textAlign: "right" }} render={({ pageNumber, totalPages }) => `${number ? `${number}, ` : ""}page ${pageNumber} sur ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

const Lines = ({ items }: { items: (string | false | undefined)[] }) => <>{items.filter((x): x is string => !!x).map((x, i) => <T key={i}>{x}</T>)}</>;
function Parties({ company: c, vat, to, label = "Client" }: { company: DocCompany; vat?: Vat; to: DocClient & { city?: string }; label?: string }) {
  return (
    <View style={s.parties}>
      <View style={s.party}>
        <T style={s.label}>De</T>
        <T style={s.bold}>{c.companyName}</T>
        <Lines items={[c.legalForm, c.address, `${c.postalCode} ${c.city}`, c.siret && `SIRET ${c.siret}`, vat?.mode !== "franchise" && c.vatNumber && `N° TVA ${c.vatNumber}`, c.phone, c.email]} />
      </View>
      <View style={s.party}>
        <T style={s.label}>{label}</T>
        <T style={s.bold}>{to.name}</T>
        <Lines items={[to.contactName && `À l'attention de ${to.contactName}`, to.address, to.city, to.siret && `SIRET ${to.siret}`, to.phone, to.email]} />
      </View>
    </View>
  );
}

const EventBlock = ({ event: e, company }: { event: DocEvent; company: DocCompany }) => (
  <View style={{ marginBottom: 20 }} wrap={false}>
    <T style={s.h2}>{e.name}</T>
    <Lines items={[when(e), where(e, company), e.guests ? `${e.guests} invités` : undefined]} />
  </View>
);

function Table({ lines, unit, label = "Prestation" }: { lines: DocLine[]; unit: string; label?: string }) {
  return (
    <View>
      <View style={s.head} fixed>
        <T style={s.name}>{label}</T>
        <T style={s.qty}>Quantité</T>
        <T style={s.num}>{unit}</T>
        <T style={s.num}>Total</T>
      </View>
      {lines.map((l, i) => (
        <View key={i} style={s.row} wrap={(l.description?.length ?? 0) + includesText(l.includes).length > 700}>
          <View style={s.name}>
            <T style={s.bold}>{l.name}</T>
            {l.description ? <T style={s.soft}>{l.description}</T> : null}
            {l.includes?.length ? <T style={s.soft}>{includesText(l.includes)}</T> : null}
          </View>
          <T style={s.qty}>{[formatQty(l.qty), l.unit && ` ${plural(l.unit, l.qty)}`]}</T>
          <T style={s.num}>{euros(l.priceCents)}</T>
          <T style={s.num}>{euros(lineTotal(l))}</T>
        </View>
      ))}
    </View>
  );
}
const Total = ({ k, v, bold }: { k: string; v: string; bold?: boolean }) => (
  <View style={bold ? s.grand : s.total}>
    <T style={bold ? {} : s.soft}>{k}</T>
    <T>{v}</T>
  </View>
);
/** Hors taxes, TVA, total. En franchise, une seule ligne et la mention légale. */
const Amounts = ({ cents, vat, label, net = "Total" }: { cents: number; vat: Vat; label: string; net?: string }) => (
  <>
    {vat.mode === "assujetti" ? (
      <>
        <Total k={`${net} HT`} v={euros(toHt(cents, vat))} />
        <Total k={`TVA ${percent(vat.rateBp)}`} v={euros(vatOf(cents, vat))} />
      </>
    ) : null}
    <Total k={label} v={euros(cents)} bold />
    {vat.mode === "franchise" ? <T style={[s.soft, { marginTop: 3, textAlign: "right" }]}>{NO_VAT}</T> : null}
  </>
);

function Signature({ signature: g, client, what }: { signature?: DocSignature; client: string; what: string }) {
  return (
    <View style={[s.block, { flexDirection: "row" }]} wrap={false}>
      <View style={[s.sign, { flex: 1 }]}>
        {g ? (
          <>
            <T style={s.bold}>{g.way === "papier" ? "Signé sur papier" : "Signé en ligne"}</T>
            <T>{`${g.name}, le ${on(dayInParis(g.at))}${g.way === "en_ligne" ? ` à ${timeInParis(g.at)}` : ""}`}</T>
            <T style={s.soft}>{what}</T>
            {g.hash ? <T style={{ color: SOFT, fontSize: 7, marginTop: 6 }}>{`Empreinte du document signé (SHA-256) : ${g.hash.slice(0, 32)} ${g.hash.slice(32)}`}</T> : null}
          </>
        ) : (
          <>
            <T style={s.bold}>{`Bon pour accord, ${client}`}</T>
            <T style={s.soft}>{what}</T>
            <View style={{ flexDirection: "row", gap: 30, marginTop: 10 }}>
              <T style={[s.soft, { width: 150 }]}>Date :</T>
              <T style={s.soft}>Nom et signature :</T>
            </View>
          </>
        )}
      </View>
    </View>
  );
}

// ------------------------------------------------------------------------------------------------ documents

function Devis({ d }: { d: DevisData }) {
  const deposit = share(d.totalCents, d.depositPct);
  const gross = linesTotal(d.lines);
  const note = d.status === "brouillon" ? "Brouillon" : d.status === "annule" ? "Annulé" : d.status === "refuse" ? "Refusé" : undefined;
  return (
    <Sheet title="Devis" number={d.number} lines={[`Établi le ${on(d.createdOn)}`, d.validUntil ? `Valable jusqu'au ${on(d.validUntil)}` : ""].filter(Boolean)} note={note} company={d.company} vat={d.vat}>
      <Parties company={d.company} vat={d.vat} to={d.client} />
      {d.event.date ? <EventBlock event={d.event} company={d.company} /> : <T style={s.h2}>{d.event.name}</T>}
      {d.message ? <T style={{ marginBottom: 18 }}>{d.message}</T> : null}
      <Table lines={d.lines} unit={d.vat.mode === "franchise" ? "Prix unitaire" : "Prix TTC"} />
      <View style={s.totals} wrap={false}>
        {d.discountCents > 0 ? (
          <>
            <Total k="Prestations" v={euros(gross)} />
            <Total k="Remise" v={euros(-d.discountCents)} />
          </>
        ) : null}
        <Amounts cents={d.totalCents} vat={d.vat} label={d.vat.mode === "franchise" ? "Total à payer" : "Total TTC"} />
      </View>
      <View style={s.block} wrap={false}>
        <T style={s.h2}>Conditions de règlement</T>
        {deposit > 0 ? <T>{`Acompte à la réservation, ${d.depositPct}\u00a0% : ${euros(deposit)}`}</T> : null}
        {d.totalCents - deposit > 0 ? <T>{`Solde ${d.balanceDays} jours avant l'événement : ${euros(d.totalCents - deposit)}`}</T> : null}
        {d.cautionCents > 0 ? <T>{`Caution, rendue après l'événement : ${euros(d.cautionCents)}`}</T> : null}
      </View>
      {d.clauses.length ? (
        <View style={s.block}>
          <T style={[s.h2, { fontFamily: "Fraunces", fontWeight: 400, fontSize: 16, lineHeight: 1.3, marginBottom: 12 }]}>Contrat de prestation</T>
          {d.clauses.map((c, i) => (
            <View key={i} wrap={c.body.length > 900} style={{ marginBottom: 9 }}>
              <View wrap={false} minPresenceAhead={30}><T style={s.bold}>{`${i + 1}. ${c.title}`}</T></View>
              {c.body.split(/\n+/).map((p, n) => <T key={n}>{p}</T>)}
            </View>
          ))}
        </View>
      ) : null}
      <Signature signature={d.signature} client={d.client.name} what={`Devis et contrat ${d.number}, ${euros(d.totalCents)}${d.vat.mode === "franchise" ? "" : " TTC"}`} />
    </Sheet>
  );
}

const INVOICE_TITLE: Record<FactureData["kind"], string> = { acompte: "Facture d'acompte", solde: "Facture", complement: "Facture", avoir: "Avoir" };
function Facture({ d }: { d: FactureData }) {
  const credit = d.kind === "avoir";
  const cents = d.amountCents;
  const pro = d.client.kind === "entreprise" || !!d.client.siret;
  const c = d.company;
  const label = d.vat.mode === "franchise" ? (credit ? "Total de l'avoir" : "Total à payer") : credit ? "Total de l'avoir TTC" : "Total à payer TTC";
  const note = !d.number ? "Projet, sans valeur de facture" : d.status === "annulee" ? (credit ? undefined : "Annulée par un avoir") : d.status === "payee" ? (credit ? "Remboursé" : "Payée") : undefined;
  const gross = d.detail ? linesTotal(d.detail.lines) : 0;
  const ht = (v: number) => toHt(v, d.vat);
  return (
    <Sheet title={INVOICE_TITLE[d.kind]} number={d.number} lines={[`${d.number ? "Émis" : "Prévu"}${credit ? "" : "e"} le ${on(d.issueOn)}`, credit ? "" : `À régler avant le ${on(d.dueOn)}`].filter(Boolean)} note={note} company={c} vat={d.vat}>
      <Parties company={c} vat={d.vat} to={d.client} />
      <View style={{ marginBottom: 18 }} wrap={false}>
        <T style={s.h2}>{d.label}</T>
        <Lines items={[credit && d.refNumber && `Corrige la facture ${d.refNumber}${d.refDate ? ` du ${on(d.refDate)}` : ""}`, d.quoteNumber && `Devis ${d.quoteNumber}`, d.event.date && `Date de la prestation : ${on(d.event.date)}`, "Nature de l'opération : prestation de services"]} />
      </View>
      {d.detail ? (
        <>
          <Table lines={d.detail.lines} unit={d.vat.mode === "franchise" ? "Prix unitaire" : "Prix TTC"} />
          <View style={[s.totals, { width: 290 }]} wrap={false}>
            {d.detail.discountCents > 0 ? (
              <>
                <Total k="Prestations" v={euros(gross)} />
                <Total k="Remise" v={euros(-d.detail.discountCents)} />
              </>
            ) : null}
            <Total k={d.vat.mode === "franchise" ? "Total des prestations" : "Total des prestations TTC"} v={euros(d.detail.totalCents)} />
            {d.detail.already.map((a) => <Total key={a.number} k={`${a.label} déjà facturé, ${a.number}`} v={euros(-a.cents)} />)}
            <Amounts cents={cents} vat={d.vat} label={label} net="Reste à payer" />
          </View>
        </>
      ) : (
        <>
          <View style={s.head}>
            <T style={s.name}>Désignation</T>
            <T style={s.qty}>Quantité</T>
            <T style={s.num}>{d.vat.mode === "franchise" ? "Prix unitaire" : "Prix HT"}</T>
            <T style={s.num}>{d.vat.mode === "franchise" ? "Total" : "Total HT"}</T>
          </View>
          <View style={s.row}>
            <T style={[s.name, s.bold]}>{d.label}</T>
            <T style={s.qty}>1</T>
            <T style={s.num}>{euros(ht(cents))}</T>
            <T style={s.num}>{euros(ht(cents))}</T>
          </View>
          <View style={s.totals} wrap={false}><Amounts cents={cents} vat={d.vat} label={label} /></View>
        </>
      )}
      {d.status === "payee" && d.paidOn ? <T style={[s.block, s.bold]}>{`${credit ? "Remboursé" : "Payée"} le ${on(d.paidOn)}${d.paidBy ? `, ${PAY_METHODS[d.paidBy].toLowerCase()}` : ""}.`}</T> : null}
      {credit ? null : (
        <View style={s.block} wrap={false}>
          <T style={s.h2}>Règlement</T>
          {c.iban ? <T>{`Virement, IBAN ${c.iban}${c.bic ? `, BIC ${c.bic}` : ""}${d.number ? `. Indiquez ${d.number} en référence.` : ""}`}</T> : null}
          <T>{`Date limite de paiement : ${on(d.dueOn)}. Pas d'escompte en cas de paiement anticipé.`}</T>
          {pro ? <T>Tout retard de paiement entraîne des pénalités au taux de trois fois l&apos;intérêt légal, et une indemnité forfaitaire de {"40\u00a0€"} pour frais de recouvrement (articles L441-10 et D441-5 du Code de commerce).</T> : <T>{"En cas de retard, des intérêts au taux légal peuvent être demandés après mise en demeure."}</T>}
        </View>
      )}
    </Sheet>
  );
}

const CHANGE = { ajoute: "Ajouté", modifie: "Modifié", retire: "Retiré" } as const;
function Avenant({ d }: { d: AvenantData }) {
  const ttc = d.vat.mode === "franchise" ? "" : " TTC";
  return (
    <Sheet title="Modification" number={d.number} lines={[`Établie le ${on(d.createdOn)}`, `Devis ${d.quoteNumber}${d.quoteSignedOn ? ` signé le ${on(d.quoteSignedOn)}` : ""}`]} company={d.company} vat={d.vat}>
      <Parties company={d.company} vat={d.vat} to={d.client} />
      <EventBlock event={d.event} company={d.company} />
      {d.note ? <T style={{ marginBottom: 18 }}>{d.note}</T> : null}
      <View style={s.head}>
        <T style={s.name}>Ce qui change</T>
        <T style={[s.num, { width: 90 }]}>{`Différence${ttc}`}</T>
      </View>
      {d.rows.map((r, i) => (
        <View key={i} style={s.row} wrap={false}>
          <View style={s.name}><T style={s.bold}>{r.name}</T><T style={s.soft}>{`${CHANGE[r.kind]}, ${r.detail}`}</T>{r.includes ? <T style={s.soft}>{includesText(r.includes)}</T> : null}</View>
          <T style={[s.num, { width: 90 }]}>{euros(r.diffCents, true)}</T>
        </View>
      ))}
      {d.other.map((o) => (
        <View key={o.label} style={s.row} wrap={false}>
          <View style={s.name}><T style={s.bold}>{o.label}</T><T style={s.soft}>{`${o.before} devient ${o.after}`}</T></View>
        </View>
      ))}
      <View style={s.totals} wrap={false}>
        <Total k={`Total signé${ttc}`} v={euros(d.beforeCents)} />
        <Total k="Différence" v={euros(d.diffCents, true)} />
        <Amounts cents={d.afterCents} vat={d.vat} label={`Nouveau total${ttc}`} />
      </View>
      <T style={s.block}>{`Le reste du devis ${d.quoteNumber} et du contrat ne change pas. La différence est reportée sur le solde, ou fait l'objet d'une facture ou d'un avoir si le solde est déjà facturé.`}</T>
      <Signature signature={d.signature} client={d.client.name} what={`Modification ${d.number}, nouveau total ${euros(d.afterCents)}${ttc}`} />
    </Sheet>
  );
}

function Commande({ d }: { d: CommandeData }) {
  const e = d.event;
  return (
    <Sheet title="Bon de commande" number={d.number} lines={[`Établi le ${on(d.createdOn)}`, d.neededOn ? `Pour le ${longDay(d.neededOn)}` : ""].filter(Boolean)} company={d.company}>
      <Parties company={d.company} to={d.vendor} label="Prestataire" />
      {e ? <EventBlock event={e} company={d.company} /> : null}
      <Table lines={d.lines.map((l) => ({ name: l.name, qty: l.qty, priceCents: l.unitCents }))} unit="Prix HT" label="Désignation" />
      <View style={s.totals} wrap={false}><Total k="Total HT" v={euros(d.totalCents)} bold /></View>
      {d.note ? <View style={s.block}><T style={s.h2}>Précisions</T><T>{d.note}</T></View> : null}
      <T style={s.block}>{`Merci de confirmer cette commande par retour de message, et d'indiquer ${d.number} sur votre facture, adressée à ${d.company.companyName}.`}</T>
    </Sheet>
  );
}

const page: { [K in DocumentKind]: (d: DocumentData[K]) => ReactElement } = { devis: (d) => <Devis d={d} />, facture: (d) => <Facture d={d} />, avenant: (d) => <Avenant d={d} />, commande: (d) => <Commande d={d} /> };
export const documentOf = <K extends DocumentKind>(kind: K, data: DocumentData[K]) => page[kind](data) as Parameters<typeof pdf>[0];

/** « Devis D-2027-004.pdf ». */
export function fileName<K extends DocumentKind>(kind: K, data: DocumentData[K]): string {
  const title = kind === "facture" ? ((data as FactureData).kind === "avoir" ? "Avoir" : "Facture") : { devis: "Devis", avenant: "Modification", commande: "Commande" }[kind as "devis" | "avenant" | "commande"];
  return `${title} ${data.number ?? "projet"}.pdf`;
}
export async function renderPdf<K extends DocumentKind>(kind: K, data: DocumentData[K]): Promise<{ blob: Blob; name: string }> {
  prepare();
  return { blob: await pdf(documentOf(kind, data)).toBlob(), name: fileName(kind, data) };
}
