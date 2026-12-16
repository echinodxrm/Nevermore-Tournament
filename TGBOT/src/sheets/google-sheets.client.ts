import { createSign } from 'node:crypto';
import { logger } from '../lib/app-logger.logger.ts';

/**
 * Google Sheets через сервисный аккаунт, без SDK: JWT (RS256) → access token → REST v4.
 * Ключ — только в env бота (GOOGLE_SERVICE_ACCOUNT_JSON), не логируется. Таблица — организатора:
 * он открывает доступ «Редактор» для client_email сервисного аккаунта.
 */
export type ServiceAccount = { client_email: string; private_key: string };

export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw || !raw.trim()) return null;
  let text = raw.trim();
  if (!text.startsWith('{')) {
    try {
      text = Buffer.from(text, 'base64').toString('utf8');
    } catch {
      return null;
    }
  }
  try {
    const j = JSON.parse(text) as Partial<ServiceAccount>;
    if (typeof j.client_email !== 'string' || typeof j.private_key !== 'string' || !j.private_key.includes('PRIVATE KEY')) return null;
    return { client_email: j.client_email, private_key: j.private_key.replace(/\\n/g, '\n') };
  } catch {
    return null;
  }
}

const b64url = (v: Buffer | string) => Buffer.from(v).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

export function signJwt(sa: ServiceAccount, nowSec: number): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(
    JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets', aud: 'https://oauth2.googleapis.com/token', iat: nowSec, exp: nowSec + 3600 }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(sa.private_key))}`;
}

/** Название листа: без запрещённых символов, до 90 знаков; в A1-нотации — в одинарных кавычках. */
export function sheetTitle(v: string): string {
  return v.replace(/[[\]*?:/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'Турнир';
}

export function a1(title: string): string {
  return `'${title.replace(/'/g, "''")}'!A1`;
}

export class GoogleSheets {
  private readonly sa: ServiceAccount;
  private token: { value: string; until: number } | null = null;

  constructor(sa: ServiceAccount) {
    this.sa = sa;
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.until) return this.token.value;
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signJwt(this.sa, Math.floor(Date.now() / 1000)) }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; error?: string } | null;
    if (!res.ok || !body?.access_token) throw new Error(`google_token:${body?.error ?? res.status}`);
    this.token = { value: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 3600) - 300) * 1000 };
    return body.access_token;
  }

  private async call(url: string, init: { method: string; body?: unknown }): Promise<unknown> {
    const res = await fetch(url, {
      method: init.method,
      headers: { authorization: `Bearer ${await this.accessToken()}`, 'content-type': 'application/json' },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => null)) as { error?: { message?: string; status?: string } } | null;
    if (!res.ok) {
      const msg = res.status === 403 || res.status === 404 ? 'нет доступа к таблице: откройте доступ «Редактор» сервисному аккаунту' : (body?.error?.message ?? `HTTP ${res.status}`);
      throw new Error(msg.slice(0, 200));
    }
    return body;
  }

  /** Лист целиком: создать при необходимости, очистить и записать значения с A1. */
  async replaceSheet(spreadsheetId: string, title: string, rows: Array<Array<string | number>>): Promise<void> {
    const meta = (await this.call(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(title,sheetId)`, { method: 'GET' })) as {
      sheets?: Array<{ properties?: { title?: string; sheetId?: number } }>;
    };
    let sheetId = (meta.sheets ?? []).find((s) => s.properties?.title === title)?.properties?.sheetId;
    if (sheetId === undefined) {
      const added = (await this.call(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
        method: 'POST',
        body: { requests: [{ addSheet: { properties: { title } } }] },
      })) as { replies?: Array<{ addSheet?: { properties?: { sheetId?: number } } }> };
      sheetId = added.replies?.[0]?.addSheet?.properties?.sheetId;
    }
    const range = encodeURIComponent(`'${title.replace(/'/g, "''")}'`);
    await this.call(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${range}:clear`, { method: 'POST', body: {} });
    await this.call(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(a1(title))}?valueInputOption=USER_ENTERED`, {
      method: 'PUT',
      body: { values: rows },
    });
    if (sheetId !== undefined) {
      // Название турнира крупно и жирно; ширина колонок по содержимому
      await this.call(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
        method: 'POST',
        body: {
          requests: [
            { repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true, fontSize: 16 } } }, fields: 'userEnteredFormat.textFormat' } },
            { autoResizeDimensions: { dimensions: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 9 } } },
          ],
        },
      });
    }
  }
}
