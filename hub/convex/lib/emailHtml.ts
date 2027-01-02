import type { Doc } from "../_generated/dataModel";

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
type Mail = Pick<Doc<"emails">, "body" | "action" | "subject">;

export const emailText = (m: Mail): string => (m.action ? `${m.body}\n\n${m.action.label} : ${m.action.url}` : m.body);

/** Un message sobre, lisible dans toutes les messageries : tableau, styles en ligne, aucune image distante. */
export function emailHtml(m: Mail, company: string): string {
  const paras = m.body.split(/\n{2,}/).map((p) => `<p style="margin:0 0 16px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const button = m.action ? `<p style="margin:24px 0"><a href="${esc(m.action.url)}" style="display:inline-block;background:#4b2a5e;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px">${esc(m.action.label)}</a></p><p style="margin:0;font-size:13px;color:#5d5463">Si le bouton ne fonctionne pas, copiez cette adresse : <br><span style="word-break:break-all">${esc(m.action.url)}</span></p>` : "";
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${esc(m.subject)}</title></head><body style="margin:0;background:#f4f2f4;padding:24px 12px;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#1b141f"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px"><tr><td style="padding:28px 32px 0;font-family:Georgia,serif;font-size:20px;color:#4b2a5e">${esc(company)}</td></tr><tr><td style="padding:20px 32px 32px">${paras}${button}</td></tr></table></td></tr></table></body></html>`;
}
