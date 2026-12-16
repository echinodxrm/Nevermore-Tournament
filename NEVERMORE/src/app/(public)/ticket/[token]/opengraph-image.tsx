import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import { getPublicTicket } from '@/features/tickets/ticket.service';

export const runtime = 'nodejs';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = 'Билет команды';

/** Превью билета для Telegram и соцсетей: команда, группа, слот, время по Москве. */
export default async function TicketOgImage({ params }: { params: { token: string } }) {
  const [t, black, semibold] = await Promise.all([
    getPublicTicket(params.token).catch(() => null),
    readFile(path.join(process.cwd(), 'public', 'fonts', 'inter', 'Inter-Black.otf')),
    readFile(path.join(process.cwd(), 'public', 'fonts', 'inter', 'Inter-SemiBold.otf')),
  ]);
  const fonts = [
    { name: 'Inter', data: black, weight: 900 as const, style: 'normal' as const },
    { name: 'Inter', data: semibold, weight: 600 as const, style: 'normal' as const },
  ];
  if (!t) {
    return new ImageResponse(
      <div style={{ display: 'flex', width: '100%', height: '100%', background: '#09070A', color: '#fff', alignItems: 'center', justifyContent: 'center', fontSize: 64, fontFamily: 'Inter', fontWeight: 900 }}>NEVERMORE</div>,
      { ...size, fonts },
    );
  }
  const d = t.startsAt ? new Date(t.startsAt) : null;
  const time = d ? d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' }) : '';
  const date = d ? d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' }) : '';
  return new ImageResponse(
    (
      <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: 'linear-gradient(135deg, #2a070b 0%, #09070A 55%)', color: '#fff', padding: 64, fontFamily: 'Inter' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 820 }}>
            <div style={{ fontSize: 30, fontWeight: 600, color: '#A89EA4' }}>{`${t.tournament.title} · ${t.stageName}`.slice(0, 70)}</div>
            <div style={{ fontSize: 96, fontWeight: 900, lineHeight: 1.05, marginTop: 12 }}>{t.groupName.slice(0, 24)}</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <div style={{ fontSize: 26, fontWeight: 600, color: '#A89EA4' }}>Слот</div>
            <div style={{ fontSize: 120, fontWeight: 900, color: '#FF5C64', lineHeight: 1 }}>{String(t.slotNumber)}</div>
          </div>
        </div>
        <div style={{ display: 'flex', borderTop: '3px dashed rgba(255,255,255,0.2)', marginTop: 36, marginBottom: 36 }} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexGrow: 1 }}>
          <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 760 }}>
            <div style={{ fontSize: 36, fontWeight: 600, color: 'rgba(255,255,255,0.6)' }}>{t.team.tag.slice(0, 12)}</div>
            <div style={{ fontSize: 72, fontWeight: 900, lineHeight: 1.05 }}>{t.team.name.slice(0, 28)}</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
            <div style={{ fontSize: 88, fontWeight: 900, lineHeight: 1 }}>{time}</div>
            <div style={{ fontSize: 30, fontWeight: 600, color: '#A89EA4', marginTop: 8 }}>{date ? `${date}, МСК` : 'время уточняется'}</div>
          </div>
        </div>
        <div style={{ display: 'flex', marginTop: 32, fontSize: 28, fontWeight: 900, color: 'rgba(255,255,255,0.5)', letterSpacing: 2 }}>NEVERMORE</div>
      </div>
    ),
    { ...size, fonts },
  );
}
