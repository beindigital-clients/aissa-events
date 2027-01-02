/** Réponses prêtes. Elles remplissent le champ de réponse : Aïssa les relit et les modifie avant l'envoi. */
import { frenchTime, longDay } from "@shared/dates";

export interface Sign { owner: string; company: string; phone: string; address: string }
export interface Person { name: string; company?: string; eventType: string; eventDate?: string }

/** « Bonjour Nadia, ». Une entreprise sans contact nommé reçoit « Bonjour, ». */
export const hello = (r: Person): string => {
  const first = r.company && r.company === r.name ? "" : (r.name.trim().split(/\s+/)[0] ?? "");
  return /^\p{L}[\p{L}'-]+$/u.test(first) && !/^(m|mr|mme|mlle|sans|dr)$/i.test(first) ? `Bonjour ${first},` : "Bonjour,";
};
const letter = (r: Person, s: Sign, body: string): string => `${hello(r)}\n\n${body}\n\nBelle journée,\n${s.owner || s.company}`;

/** `date` : l'état du jour demandé à l'Espace Events. */
export function readyReplies(r: Person, s: Sign, date: "libre" | "option" | "prise" | "inconnue"): { label: string; text: string }[] {
  const day = r.eventDate ? longDay(r.eventDate) : "";
  const thanks = "Merci pour votre message.";
  const phone = s.phone ? ` Vous pouvez aussi me joindre au ${s.phone}.` : "";
  const first =
    date === "libre"
      ? { label: "La date est libre", text: `${thanks} L'Espace Events est libre le ${day}. Je vous prépare une proposition et vous l'envoie sous 48 heures.` }
      : date === "option"
        ? { label: "Une option est posée", text: `${thanks} Une autre personne a posé une option sur le ${day}, mais rien n'est encore signé. Je peux vous préparer une proposition dès maintenant. Avez-vous une deuxième date possible ?` }
        : date === "prise"
          ? { label: "La date est prise", text: `${thanks} L'Espace Events est déjà réservé le ${day}. Avez-vous une autre date possible ? Je vous réponds aussitôt sur sa disponibilité.` }
          : { label: "Demander la date", text: `${thanks} Pour vérifier la disponibilité de l'Espace Events, pouvez-vous m'indiquer la date souhaitée, ou deux ou trois dates possibles ?` };
  return [
    first,
    { label: "Demander à appeler", text: `${thanks} Pour bien préparer votre événement, j'aimerais en parler avec vous. Quand puis-je vous appeler ?${phone}` },
    { label: "Décliner", text: day ? `${thanks} Je ne peux malheureusement pas vous recevoir le ${day}. Si une autre date vous convient, écrivez-moi.` : `${thanks} Je ne peux malheureusement pas répondre à votre demande. Si votre projet évolue, écrivez-moi.` },
  ].map((t) => ({ label: t.label, text: letter(r, s, t.text) }));
}

export const visitText = (r: Person, s: Sign, date: string, time: string): string =>
  letter(r, s, `Je vous propose de visiter l'Espace Events le ${longDay(date)} à ${frenchTime(time)}.${s.address ? ` L'adresse : ${s.address}.` : ""} Ce créneau vous convient-il ?`);
