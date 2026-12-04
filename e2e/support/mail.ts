import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { env } from './env.js';

type ImapFailure = Error & {
  response?: unknown;
  responseText?: unknown;
  responseStatus?: unknown;
  executedCommand?: unknown;
  command?: unknown;
};

function redact(value: unknown): string {
  let text = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value ?? '');
  if (env.imapPassword) text = text.replaceAll(env.imapPassword, '[redacted]');
  if (env.imapUser) text = text.replaceAll(env.imapUser, '[mailbox]');
  return text.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email]');
}

function safeCommand(value: unknown): string {
  const command = redact(value).trim();
  const parts = command.split(/\s+/);
  const loginIndex = parts.findIndex((part) => /^(LOGIN|AUTHENTICATE)$/i.test(part));
  if (loginIndex < 0) return command;
  const tag = parts[0] ?? 'tag';
  const verb = parts[loginIndex].toUpperCase();
  const mechanism = verb === 'AUTHENTICATE' ? ` ${parts[loginIndex + 1] ?? ''}` : '';
  return `${tag} ${verb}${mechanism} [credentials redacted]`;
}

function logImapFailure(stage: string, folder: string | undefined, error: unknown): void {
  const err = error as ImapFailure;
  const command = err?.executedCommand ?? err?.command ?? 'unknown';
  const response = err?.responseText ?? err?.response ?? err?.message ?? String(error);
  console.warn('[IMAP]', JSON.stringify({
    stage,
    folder: folder ?? null,
    command: safeCommand(command),
    responseStatus: redact(err?.responseStatus),
    response: redact(response),
  }));
}

/**
 * The BE sends e-mail inside the request (SMTP to Gmail), so register, forgot-password and the
 * site-survey steps that notify someone take 8-10 s locally. UI waits after those actions use this.
 */
export const MAIL_ACTION_TIMEOUT = 30_000;

export async function checkImapConnection(): Promise<void> {
  const client = createClient();
  try {
    await client.connect();
  } catch (error) {
    logImapFailure('connect/authenticate', undefined, error);
    throw new Error('IMAP connection or authentication failed; see sanitized IMAP diagnostics.');
  }
  try {
    await client.logout();
  } catch (error) {
    // Authentication has already succeeded. A failed LOGOUT must not prevent the suite from using the mailbox.
    logImapFailure('logout', undefined, error);
  }
}

function createClient() {
  return new ImapFlow({
    host: env.imapHost,
    port: env.imapPort,
    secure: true,
    auth: { user: env.imapUser, pass: env.imapPassword },
    logger: false,
  });
}

interface MailboxTarget { path: string; label: string }

function mailboxTargets(boxes: Awaited<ReturnType<ImapFlow['list']>>): MailboxTarget[] {
  const inbox = boxes.find((box) => box.path.toUpperCase() === 'INBOX' || box.specialUse === '\\Inbox');
  const targets: MailboxTarget[] = [{ path: inbox?.path ?? 'INBOX', label: 'INBOX' }];
  for (const [specialUse, label] of [['\\Junk', 'Junk'], ['\\All', 'All']] as const) {
    const box = boxes.find((candidate) => candidate.specialUse === specialUse);
    if (box && !targets.some((target) => target.path === box.path)) {
      targets.push({ path: box.path, label });
    }
  }
  return targets;
}

export async function waitForOtp(recipient: string, sentAfter: Date, timeoutMs = 60_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  let poll = 0;
  while (Date.now() < deadline) {
    poll += 1;
    let scanned = 0;
    console.log(`[global-setup ${new Date().toISOString()}] đang chờ OTP, lần ${poll}, đã quét ${scanned} thư`);
    const client = createClient();
    try {
      await client.connect();
      let boxes: Awaited<ReturnType<ImapFlow['list']>> = [];
      try {
        boxes = await client.list();
      } catch (error) {
        lastError = error;
        logImapFailure('LIST', undefined, error);
      }

      for (const box of mailboxTargets(boxes)) {
        let release: (() => void) | undefined;
        try {
          const lock = await client.getMailboxLock(box.path);
          release = lock.release;
          // Search by date only; Gmail's SEARCH TO handling can mishandle plus-address aliases.
          const uids = await client.search({ since: sentAfter }, { uid: true });
          if (uids === false || uids.length === 0) continue;

          const messages = (await client.fetchAll(uids, { source: true, internalDate: true }, { uid: true }))
            .filter((message) => !!message.source && !!message.internalDate)
            .sort((a, b) => new Date(b.internalDate!).getTime() - new Date(a.internalDate!).getTime());
          scanned += messages.length;
          for (const message of messages) {
            if (new Date(message.internalDate!).getTime() < sentAfter.getTime() - 1_000) continue;
            try {
              const parsed = await simpleParser(message.source!, {});
              const addresses = Array.isArray(parsed.to) ? parsed.to : parsed.to ? [parsed.to] : [];
              const recipients = addresses.flatMap((address) => address.value)
                .map((address) => address.address?.toLowerCase());
              if (!recipients.includes(recipient.toLowerCase())) continue;
              const body = `${parsed.subject ?? ''}\n${parsed.text ?? ''}`;
              const match = body.match(/(?:otp|verification|reset|code|mã)[^\d]{0,40}(\d{6})/i)
                ?? body.match(/\b(\d{6})\b/);
              if (match) {
                console.log(`[global-setup ${new Date().toISOString()}] tìm thấy OTP ở lần polling ${poll}, đã quét ${scanned} thư`);
                return match[1];
              }
            } catch (error) {
              lastError = error;
              logImapFailure('parse message', box.label, error);
            }
          }
        } catch (error) {
          lastError = error;
          logImapFailure('SELECT/SEARCH/FETCH', box.label, error);
          // A mailbox-specific error should not prevent checking INBOX or another discovered folder.
        } finally {
          release?.();
        }
      }
    } catch (error) {
      lastError = error;
      logImapFailure('connect/list', undefined, error);
    } finally {
      if (client.usable) {
        try {
          await client.logout();
        } catch (error) {
          logImapFailure('logout', undefined, error);
        }
      }
    }
    console.log(`[global-setup ${new Date().toISOString()}] đang chờ OTP, lần ${poll}, đã quét ${scanned} thư`);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  const detail = lastError instanceof Error ? `; last IMAP error: ${redact(lastError.message)}` : '';
  throw new Error(`OTP email was not found for recipient within ${timeoutMs}ms${detail}`);
}
