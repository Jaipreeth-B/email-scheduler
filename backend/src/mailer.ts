import nodemailer, { type Transporter } from 'nodemailer';
import { config } from './config';

/**
 * One SMTP transport per worker process.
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

export function getTransporter(): Promise<Transporter> {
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

export function previewUrl(info: unknown): string | false {
  return nodemailer.getTestMessageUrl(info as Parameters<typeof nodemailer.getTestMessageUrl>[0]);
}
