import { StateEmpty } from '@/components/states/StateEmpty';
import { formatDateTime } from '@/lib/helpers.format';
import type { BroadcastHistoryItem } from '@/features/broadcasts/broadcast.service';

const AUDIENCE: Record<BroadcastHistoryItem['audience'], string> = { tournament: 'весь турнир', stage: 'стадия', group: 'группа', platform: 'все пользователи бота' };

/** Текст в журнале хранится уже с HTML-экранированием — показываем без тегов и сущностей. */
function plain(html: string): string {
  return html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

export function BroadcastHistory({ items }: { items: BroadcastHistoryItem[] }) {
  if (items.length === 0) return <StateEmpty title="Рассылок ещё не было" hint="Здесь появится журнал: кому, когда и сколько получателей." />;
  return (
    <ul className="divide-y divide-line/60 rounded-2xl border border-line">
      {items.map((b) => (
        <li key={b.id} className="space-y-1 p-4 text-sm">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted">
            <span>{formatDateTime(b.createdAt)}</span>
            <span>{AUDIENCE[b.audience]}</span>
            <span className="font-semibold text-white/80">{b.recipients} получателей</span>
            {b.author && <span>@{b.author}</span>}
          </div>
          <p className="line-clamp-3 whitespace-pre-line text-white/80">{plain(b.text)}</p>
        </li>
      ))}
    </ul>
  );
}
