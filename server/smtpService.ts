import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { getDb } from './db.ts';
import {
  escapeSmtpDotStuffing,
  formatFromHeader,
  isValidEmailAddress,
  isValidSmtpHostname,
  sanitizeSmtpHeaderValue,
} from './phase6Engine.ts';

export interface ActiveSmtpConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  fromAddress: string;
  fromName: string;
  configured: boolean;
  source: 'env' | 'database' | 'none';
}

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  category?: string;
}

export interface SendMailResult {
  ok: boolean;
  status: 'sent' | 'failed' | 'skipped';
  host?: string;
  error?: string;
}

export function loadActiveSmtpConfig(): ActiveSmtpConfig {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('smtp_host','smtp_port','smtp_username','smtp_password','smtp_from_email','smtp_from_name')"
    )
    .all() as Array<{ setting_key: string; setting_value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) map[r.setting_key] = r.setting_value || '';

  const envHost = (process.env.MAIL_HOST || '').trim();
  const host = envHost || (map.smtp_host || '').trim();
  const portRaw = Number((process.env.MAIL_PORT || '').trim() || map.smtp_port || 587);
  const port = Number.isInteger(portRaw) && portRaw >= 1 && portRaw <= 65535 ? portRaw : 587;
  const username = (process.env.MAIL_USERNAME || '').trim() || (map.smtp_username || '').trim();
  const password = (process.env.MAIL_PASSWORD || '').trim() || (map.smtp_password || '').trim();
  const fromAddress =
    (process.env.MAIL_FROM_ADDRESS || '').trim() || (map.smtp_from_email || '').trim() || 'noreply@taiyaridesk.in';
  const fromName = (map.smtp_from_name || '').trim() || 'TaiyariDesk';

  const configured = Boolean(host && isValidSmtpHostname(host) && isValidEmailAddress(fromAddress) && (password || username === ''));
  const source: ActiveSmtpConfig['source'] = envHost ? 'env' : map.smtp_host ? 'database' : 'none';

  return { host, port, username, password, fromAddress, fromName, configured, source };
}

function logEmailAttempt(
  recipient: string,
  subject: string,
  category: string,
  status: 'sent' | 'failed' | 'skipped',
  providerHost: string,
  errorMessage = ''
) {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO email_logs (recipient_email, subject, category, status, provider_host, error_message)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      sanitizeSmtpHeaderValue(recipient, 180),
      sanitizeSmtpHeaderValue(subject, 200),
      sanitizeSmtpHeaderValue(category || 'general', 60),
      status,
      sanitizeSmtpHeaderValue(providerHost, 160),
      String(errorMessage || '').slice(0, 300)
    );
  } catch {
    // Non-fatal logging fallback
  }
}

interface SmtpLineReader {
  readResponse: () => Promise<{ code: number; text: string }>;
  sendCommand: (cmd: string) => Promise<{ code: number; text: string }>;
  writeRaw: (data: string) => void;
  close: () => void;
  replaceSocket: (s: net.Socket | tls.TLSSocket) => void;
}

function createSmtpSession(initialSocket: net.Socket | tls.TLSSocket, timeoutMs = 8000): SmtpLineReader {
  let socket = initialSocket;
  let buffer = '';
  const waiters: Array<{
    resolve: (res: { code: number; text: string }) => void;
    reject: (err: Error) => void;
  }> = [];

  let collectedLines: string[] = [];

  const failAll = (err: Error) => {
    while (waiters.length > 0) {
      const w = waiters.shift()!;
      w.reject(err);
    }
  };

  const attachListeners = (sock: net.Socket | tls.TLSSocket) => {
    sock.setTimeout(timeoutMs);
    sock.on('data', (chunk: Buffer | string) => {
      buffer += chunk.toString('utf8');
      let idx = buffer.indexOf('\n');
      while (idx !== -1) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        collectedLines.push(line);
        // End of SMTP multi-line response has a space after 3-digit code (e.g. "250 OK")
        const match = /^(\d{3})([ -])/.exec(line);
        if (match && match[2] === ' ') {
          const code = Number(match[1]);
          const text = collectedLines.join('\n');
          collectedLines = [];
          const w = waiters.shift();
          if (w) w.resolve({ code, text });
        }
        idx = buffer.indexOf('\n');
      }
    });
    sock.on('timeout', () => failAll(new Error('SMTP connection timed out.')));
    sock.on('error', (err) => failAll(err instanceof Error ? err : new Error(String(err))));
    sock.on('close', () => failAll(new Error('SMTP connection closed unexpectedly.')));
  };

  attachListeners(socket);

  const readResponse = () =>
    new Promise<{ code: number; text: string }>((resolve, reject) => {
      waiters.push({ resolve, reject });
    });

  const sendCommand = async (cmd: string) => {
    socket.write(`${cmd}\r\n`);
    return readResponse();
  };

  return {
    readResponse,
    sendCommand,
    writeRaw: (data: string) => socket.write(data),
    close: () => {
      try {
        socket.end();
        socket.destroy();
      } catch {
        // ignore close error
      }
    },
    replaceSocket: (nextSocket: net.Socket | tls.TLSSocket) => {
      socket.removeAllListeners('data');
      socket.removeAllListeners('timeout');
      socket.removeAllListeners('error');
      socket.removeAllListeners('close');
      socket = nextSocket;
      buffer = '';
      collectedLines = [];
      attachListeners(socket);
    },
  };
}

function connectSocket(host: string, port: number, useImplicitTls: boolean, timeoutMs = 8000): Promise<net.Socket | tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => reject(err);
    if (useImplicitTls) {
      const sock = tls.connect({ host, port, servername: host, timeout: timeoutMs }, () => {
        sock.removeListener('error', onError);
        resolve(sock);
      });
      sock.once('error', onError);
    } else {
      const sock = net.connect({ host, port }, () => {
        sock.removeListener('error', onError);
        resolve(sock);
      });
      sock.setTimeout(timeoutMs, () => {
        sock.destroy();
        reject(new Error('SMTP TCP connection timed out.'));
      });
      sock.once('error', onError);
    }
  });
}

function upgradeToStartTls(socket: net.Socket, host: string, timeoutMs = 8000): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const tlsSock = tls.connect(
      { socket, servername: host, timeout: timeoutMs },
      () => resolve(tlsSock)
    );
    tlsSock.once('error', (err) => reject(err));
  });
}

function buildMimeMessage(cfg: ActiveSmtpConfig, input: SendMailInput): string {
  const safeTo = sanitizeSmtpHeaderValue(input.to, 180);
  const safeSubject = sanitizeSmtpHeaderValue(input.subject, 200);
  const encodedSubject = `=?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=`;
  const boundary = `td_${crypto.randomBytes(12).toString('hex')}`;
  const dateHeader = new Date().toUTCString();
  const msgId = `<${crypto.randomUUID()}@${cfg.fromAddress.split('@')[1] || 'taiyaridesk.in'}>`;

  const headers = [
    `From: ${formatFromHeader(cfg.fromName, cfg.fromAddress)}`,
    `To: <${safeTo}>`,
    `Subject: ${encodedSubject}`,
    `Date: ${dateHeader}`,
    `Message-ID: ${msgId}`,
    'MIME-Version: 1.0',
  ];

  if (input.html) {
    headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);
    const textB64 = Buffer.from(input.text, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');
    const htmlB64 = Buffer.from(input.html, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');
    const body = [
      `--${boundary}`,
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      textB64,
      `--${boundary}`,
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      htmlB64,
      `--${boundary}--`,
      '',
    ].join('\r\n');
    return `${headers.join('\r\n')}\r\n\r\n${body}`;
  }

  headers.push('Content-Type: text/plain; charset=UTF-8');
  headers.push('Content-Transfer-Encoding: base64');
  const textB64 = Buffer.from(input.text, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');
  return `${headers.join('\r\n')}\r\n\r\n${textB64}\r\n`;
}

export async function sendSmtpEmail(input: SendMailInput, overrideConfig?: ActiveSmtpConfig): Promise<SendMailResult> {
  const cfg = overrideConfig || loadActiveSmtpConfig();
  const safeTo = sanitizeSmtpHeaderValue(input.to, 180);
  const category = input.category || 'general';

  if (!isValidEmailAddress(safeTo)) {
    logEmailAttempt(safeTo, input.subject, category, 'failed', cfg.host, 'Invalid recipient email address.');
    return { ok: false, status: 'failed', host: cfg.host, error: 'Invalid recipient email address.' };
  }

  if (!cfg.configured || !cfg.host || !isValidSmtpHostname(cfg.host)) {
    logEmailAttempt(safeTo, input.subject, category, 'skipped', cfg.host, 'SMTP server is not configured.');
    return {
      ok: false,
      status: 'skipped',
      host: cfg.host,
      error: 'SMTP host or credentials are not configured yet in Admin Settings > System Config.',
    };
  }

  let session: SmtpLineReader | null = null;
  try {
    const useImplicitTls = cfg.port === 465;
    const rawSocket = await connectSocket(cfg.host, cfg.port, useImplicitTls, 8000);
    session = createSmtpSession(rawSocket, 8000);

    const greeting = await session.readResponse();
    if (greeting.code >= 400) throw new Error(`SMTP greeting rejected (${greeting.code}): ${greeting.text}`);

    const heloDomain = sanitizeSmtpHeaderValue(cfg.fromAddress.split('@')[1] || 'taiyaridesk.in', 100);
    let ehlo = await session.sendCommand(`EHLO ${heloDomain}`);
    if (ehlo.code >= 400) throw new Error(`EHLO rejected (${ehlo.code}): ${ehlo.text}`);

    // Upgrade via STARTTLS on non-465 ports when server advertises it
    if (!useImplicitTls && /STARTTLS/i.test(ehlo.text)) {
      const startTlsRes = await session.sendCommand('STARTTLS');
      if (startTlsRes.code !== 220) {
        throw new Error(`STARTTLS rejected (${startTlsRes.code}): ${startTlsRes.text}`);
      }
      const tlsSocket = await upgradeToStartTls(rawSocket as net.Socket, cfg.host, 8000);
      session.replaceSocket(tlsSocket);
      ehlo = await session.sendCommand(`EHLO ${heloDomain}`);
      if (ehlo.code >= 400) throw new Error(`Post-TLS EHLO rejected (${ehlo.code}): ${ehlo.text}`);
    }

    if (cfg.username && cfg.password) {
      if (/AUTH\b.*PLAIN/i.test(ehlo.text)) {
        const token = Buffer.from(`\0${cfg.username}\0${cfg.password}`, 'utf8').toString('base64');
        const authRes = await session.sendCommand(`AUTH PLAIN ${token}`);
        if (authRes.code !== 235) throw new Error(`SMTP AUTH PLAIN failed (${authRes.code}). Check username/password.`);
      } else {
        const authStart = await session.sendCommand('AUTH LOGIN');
        if (authStart.code !== 334) throw new Error(`SMTP AUTH LOGIN rejected (${authStart.code}).`);
        const uRes = await session.sendCommand(Buffer.from(cfg.username, 'utf8').toString('base64'));
        if (uRes.code !== 334) throw new Error(`SMTP username rejected (${uRes.code}).`);
        const pRes = await session.sendCommand(Buffer.from(cfg.password, 'utf8').toString('base64'));
        if (pRes.code !== 235) throw new Error(`SMTP password rejected (${pRes.code}).`);
      }
    }

    const fromRes = await session.sendCommand(`MAIL FROM:<${sanitizeSmtpHeaderValue(cfg.fromAddress, 180)}>`);
    if (fromRes.code >= 400) throw new Error(`MAIL FROM rejected (${fromRes.code}): ${fromRes.text}`);

    const rcptRes = await session.sendCommand(`RCPT TO:<${safeTo}>`);
    if (rcptRes.code >= 400) throw new Error(`RCPT TO rejected (${rcptRes.code}): ${rcptRes.text}`);

    const dataStart = await session.sendCommand('DATA');
    if (dataStart.code !== 354) throw new Error(`DATA command rejected (${dataStart.code}).`);

    const mime = buildMimeMessage(cfg, input);
    session.writeRaw(`${escapeSmtpDotStuffing(mime)}\r\n.\r\n`);
    const sendRes = await session.readResponse();
    if (sendRes.code >= 400) throw new Error(`Message rejected (${sendRes.code}): ${sendRes.text}`);

    try {
      await session.sendCommand('QUIT');
    } catch {
      // Server may drop immediately after QUIT
    }

    logEmailAttempt(safeTo, input.subject, category, 'sent', cfg.host);
    return { ok: true, status: 'sent', host: cfg.host };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SMTP delivery failed.';
    logEmailAttempt(safeTo, input.subject, category, 'failed', cfg.host, msg);
    return { ok: false, status: 'failed', host: cfg.host, error: msg };
  } finally {
    session?.close();
  }
}

export function fireAndForgetSmtpEmail(input: SendMailInput): void {
  const cfg = loadActiveSmtpConfig();
  if (!cfg.configured) return;
  void sendSmtpEmail(input, cfg);
}
