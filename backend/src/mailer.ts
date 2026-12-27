import nodemailer, { type Transporter } from 'nodemailer';
import { config } from './config';

export interface OutgoingEmail {
  /** The signed-in user who created the campaign. */
  senderEmail: string;
  to: string;
  subject: string;
  text: string;
}

export interface SendResult {
  messageId: string;
  previewUrl: string | null;
}

/** Brevo has no sending credits left. Not a problem with this particular email. */
export class BrevoQuotaError extends Error {}

/** Send one email with the configured provider (EMAIL_PROVIDER). */
export function sendEmail(email: OutgoingEmail): Promise<SendResult> {
  return config.emailProvider === 'brevo' ? sendWithBrevo(email) : sendWithSmtp(email);
}

/**
 * Brevo's HTTP API (port 443). Used in the cloud because Render's free
 * services block the SMTP ports. These emails reach REAL inboxes.
 */
async function sendWithBrevo(email: OutgoingEmail): Promise<SendResult> {
  const res = await fetch(config.brevo.apiUrl, {
    method: 'POST',
    headers: { 'api-key': config.brevo.apiKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      // Brevo only sends from an address verified in the Brevo account, so the
      // campaign's owner goes into reply-to instead.
      sender: { name: config.brevo.senderName, email: config.brevo.senderEmail },
      replyTo: { email: email.senderEmail },
      to: [{ email: email.to }],
      subject: email.subject,
      textContent: email.text,
    }),
    signal: AbortSignal.timeout(20_000),
  });

  const data = (await res.json().catch(() => ({}))) as { messageId?: string; code?: string; message?: string };
  if (res.ok) return { messageId: data.messageId ?? 'unknown', previewUrl: null };

  const reason = `Brevo ${res.status}: ${data.message ?? data.code ?? res.statusText}`;
  if (res.status === 402 || data.code === 'not_enough_credits') throw new BrevoQuotaError(reason);
  throw new Error(reason);
}

/**
 * SMTP, one transport per worker process.
 *
 * - If SMTP_HOST/SMTP_USER/SMTP_PASS are set, that server is used (e.g. a
 *   real provider, or a fixed Ethereal account so preview links stay stable).
 * - Otherwise a throw-away Ethereal test account is created once on first use.
 *   Ethereal accepts mail but never delivers it; every message gets a preview URL.
 */
let transporterPromise: Promise<Transporter> | null = null;

async function createTransporter(): Promise<Transporter> {
  if (config.smtp.host && config.smtp.user && config.smtp.pass) {
    console.log(`[mailer] Using SMTP server ${config.smtp.host}:${config.smtp.port}`);
    return nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.port === 465,
      auth: { user: config.smtp.user, pass: config.smtp.pass },
    });
  }

  const account = await nodemailer.createTestAccount();
  console.log(`[mailer] Created Ethereal test account ${account.user} (login at https://ethereal.email)`);
  return nodemailer.createTransport({
    host: account.smtp.host,
    port: account.smtp.port,
    secure: account.smtp.secure,
    auth: { user: account.user, pass: account.pass },
  });
}

function getTransporter(): Promise<Transporter> {
  // Cache the promise (not the result) so concurrent jobs at startup share one
  // account instead of each creating their own.
  if (!transporterPromise) {
    transporterPromise = createTransporter().catch((err) => {
      transporterPromise = null; // let the next job retry
      throw err;
    });
  }
  return transporterPromise;
}

async function sendWithSmtp(email: OutgoingEmail): Promise<SendResult> {
  const transporter = await getTransporter();
  const info = await transporter.sendMail({
    from: email.senderEmail,
    to: email.to,
    subject: email.subject,
    text: email.text,
  });
  return { messageId: info.messageId, previewUrl: nodemailer.getTestMessageUrl(info) || null };
}
