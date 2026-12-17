import { env, isProduction } from "../env";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * Sends transactional mail through Resend when RESEND_API_KEY is configured.
 * Without a key, development/test logs the message body (which contains the
 * reset link); production logs a warning without the body and the request
 * still returns a generic success to avoid leaking account existence.
 */
export async function sendMail(message: MailMessage): Promise<boolean> {
  const apiKey = env.RESEND_API_KEY;
  if (!apiKey) {
    if (!isProduction) {
      console.log(`[mail:dev] to=${message.to} subject=${message.subject}\n${message.text}`);
    } else {
      console.warn("[mail] RESEND_API_KEY is not configured; transactional email was not sent");
    }
    return false;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [message.to],
      subject: message.subject,
      text: message.text
    })
  });
  if (!response.ok) {
    throw new Error(`Mail provider rejected the message (status ${response.status})`);
  }
  return true;
}

export function passwordResetEmail(resetUrl: string, ttlMinutes: number): MailMessage["text"] {
  return [
    "We received a request to reset your SSA password.",
    "",
    `Open this link within ${ttlMinutes} minutes to choose a new password:`,
    resetUrl,
    "",
    "The link can be used once. If you did not request this, you can ignore this email — your password stays unchanged."
  ].join("\n");
}
