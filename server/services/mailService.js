import nodemailer from 'nodemailer';
import StoreSettings from '../models/StoreSettings.js';
import { env, isProd, isTest } from '../config/env.js';
import { logger } from '../config/logger.js';
import { decrypt } from '../utils/crypto.js';
import { escapeHtml } from '../utils/helpers.js';
import { getSettings } from './settingsService.js';

export const testOutbox = []; // filled only in tests

async function smtpConfig() {
  const doc = await StoreSettings.findOne({ key: 'store' }).select('+email.passEncrypted').lean();
  const e = doc?.email;
  if (e?.host) return { host: e.host, port: e.port, user: e.user, pass: e.passEncrypted && decrypt(e.passEncrypted), from: e.from };
  if (env.SMTP_HOST) return { host: env.SMTP_HOST, port: env.SMTP_PORT, user: env.SMTP_USER, pass: env.SMTP_PASS, from: env.MAIL_FROM };
  return null;
}
const transport = (c) =>
  nodemailer.createTransport({
    host: c.host, port: c.port, secure: c.port === 465, requireTLS: isProd && c.port !== 465,
    auth: c.user ? { user: c.user, pass: c.pass } : undefined,
    connectionTimeout: 10_000, socketTimeout: 20_000,
  });

export async function verifySmtp() {
  const c = await smtpConfig();
  if (!c) throw new Error('No SMTP server is configured');
  await transport(c).verify();
}

/** Sends one email. `lines` are plain text and are escaped here. Failures are logged, never thrown. */
export async function sendMail({ to, subject, heading, lines = [], button, attachments }) {
  try {
    const s = await getSettings();
    const c = await smtpConfig();
    const text = [heading, ...lines, button && `${button.label}: ${button.url}`].filter(Boolean).join('\n\n');
    if (isTest) { testOutbox.push({ to, subject, text }); return true; }
    if (!c) {
      if (isProd) logger.error({ subject }, 'Email not sent: SMTP is not configured');
      else logger.info(`Email (SMTP not configured)\nTo: ${to}\nSubject: ${subject}\n${text}`);
      return false;
    }
    const html = `<div style="background:#f3f6fb;padding:24px;font-family:Arial,sans-serif;color:#16233b">
<div style="max-width:560px;margin:auto;background:#fff;border-radius:10px;overflow:hidden">
<div style="background:#1455d9;color:#fff;padding:18px 24px;font-size:20px;font-weight:bold">${escapeHtml(s.general.name)}</div>
<div style="padding:24px"><h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(heading || subject)}</h1>
${lines.map((l) => `<p style="line-height:1.55;margin:0 0 12px">${escapeHtml(l)}</p>`).join('')}
${button ? `<p><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#1455d9;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">${escapeHtml(button.label)}</a></p>` : ''}
</div></div></div>`;
    await transport(c).sendMail({ from: c.from || `${s.general.name} <${c.user}>`, to, subject, text, html, attachments });
    return true;
  } catch (err) {
    logger.error({ err, subject }, 'Email failed');
    return false;
  }
}
