// Envoi d'e-mails transactionnels (mot de passe oublié) via Resend.
//
// Aucun compte ni clé n'est nécessaire pour faire tourner l'appli : tant
// que RESEND_API_KEY et EMAIL_FROM ne sont pas définis, l'envoi est
// simplement désactivé et le flux par code du propriétaire reste le seul
// chemin (voir requestReset dans actions.ts).
//
// Configuration (variables d'environnement, sur Railway : tableau de bord
// du service) :
//   RESEND_API_KEY : clé API Resend (tableau de bord Resend → API Keys).
//   EMAIL_FROM     : adresse d'expédition, du domaine vérifié dans Resend,
//                    par exemple « Access Truck <contact@exemple.fr> ».
//                    Sans domaine vérifié, Resend n'envoie qu'à l'adresse
//                    du compte (onboarding@resend.dev) : l'envoi aux
//                    utilisateurs ne marchera pas.
// Offre gratuite Resend (vérifiée le 2 janvier 2027 sur resend.com) :
// 3 000 e-mails/mois, 100/jour maximum, 3 domaines vérifiés, sans carte
// bancaire. Au-delà du quota, l'envoi est rejeté : la demande reste
// enregistrée et le propriétaire peut toujours transmettre un code.

const RESEND_API_URL = "https://api.resend.com/emails";

/** Vrai quand l'envoi d'e-mail est configuré (clé + expéditeur). */
export function isEmailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY?.trim() && !!process.env.EMAIL_FROM?.trim();
}

/**
 * Envoie le code de réinitialisation par e-mail. Ne jette jamais : en cas
 * d'échec (clé invalide, quota dépassé, réseau), renvoie ok: false et
 * l'appelant garde le secours par code du propriétaire.
 */
export async function sendResetCodeEmail(
  to: string,
  code: string,
): Promise<{ ok: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) return { ok: false, error: "Envoi d'e-mail non configuré." };
  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      // Sans délai, une API injoignable bloquerait la demande : 10 s maximum.
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        from,
        to: [to],
        subject: "Access Truck — ton code de réinitialisation",
        text:
          `Bonjour,\n\n` +
          `Tu as demandé à réinitialiser ton mot de passe Access Truck.\n\n` +
          `Ton code : ${code}\n\n` +
          `Il est valable 2 heures, pour 5 essais maximum. Saisis-le dans l'appli, ` +
          `dans « Mot de passe oublié », avec ton nouveau mot de passe.\n\n` +
          `Si ce n'est pas toi qui as fait cette demande, ignore ce message : ` +
          `ton mot de passe actuel reste valable.\n\n` +
          `— Access Truck`,
        html:
          `<p>Bonjour,</p>` +
          `<p>Tu as demandé à réinitialiser ton mot de passe Access Truck.</p>` +
          `<p>Ton code : <strong style="font-size: 20px; letter-spacing: 0.2em;">${code}</strong></p>` +
          `<p>Il est valable 2 heures, pour 5 essais maximum. Saisis-le dans l'appli, ` +
          `dans « Mot de passe oublié », avec ton nouveau mot de passe.</p>` +
          `<p>Si ce n'est pas toi qui as fait cette demande, ignore ce message : ` +
          `ton mot de passe actuel reste valable.</p>` +
          `<p>— Access Truck</p>`,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`[email] Resend a rejeté l'envoi (${res.status}) : ${detail.slice(0, 200)}`);
      return { ok: false, error: `Envoi refusé par Resend (${res.status}).` };
    }
    return { ok: true };
  } catch (e) {
    console.error("[email] échec de l'envoi :", e instanceof Error ? e.message : e);
    return { ok: false, error: "Envoi impossible (réseau)." };
  }
}
