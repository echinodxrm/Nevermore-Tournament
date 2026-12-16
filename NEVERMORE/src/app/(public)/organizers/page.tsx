import type { Metadata } from 'next';
import Link from 'next/link';
import { uiButtonClass } from '@/components/ui/UiButton';
import { UiReveal } from '@/components/ui/UiReveal';
import { getServerEnv } from '@/config/env.config';
import { listPublicTeams, listPublicTournaments } from '@/features/public/public-data.service';
import { pluralRu } from '@/lib/helpers.format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Для организаторов',
  description: 'Регистрация капитанов в Telegram, пруфы подписок, таблицы и картинки итогов в вашем дизайне. Площадка для турниров PUBG Mobile.',
};

/* ---------------------------- Демо-фрагменты продукта ---------------------------- */

/** Сообщение бота с приглашением: группы с занятостью, одна «нажимается». */
function BotInviteDemo() {
  const groups = [
    { name: 'Группа A', time: '18:00', filled: 12, cap: 18 },
    { name: 'Группа B', time: '21:00', filled: 18, cap: 18 },
    { name: 'Группа C', time: '18:00', filled: 7, cap: 18 },
  ];
  return (
    <div className="w-full max-w-sm rounded-[22px] border border-white/10 bg-[#17212b] p-3 shadow-lift">
      <div className="flex items-center gap-2 px-1 pb-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-accent to-accent-deep font-display text-sm font-black">N</span>
        <div className="leading-tight">
          <div className="text-sm font-semibold">Nevermore</div>
          <div className="text-[11px] text-[#7f91a4]">бот</div>
        </div>
      </div>
      <div className="rounded-2xl rounded-tl-md bg-[#182533] p-3 text-[13px] leading-relaxed text-[#e9eef3]">
        <div>
          🏆 <b>Winter Cup</b>
        </div>
        <div>
          <b>SEMI-FINAL</b> · [BRV] Black Ravens
        </div>
        <div className="mt-2 text-[#c6d1dc]">Команда прошла в эту стадию. Выберите группу — слот закрепится сразу.</div>
        <div className="mt-2 text-[#c6d1dc]">⏰ Дедлайн: 05/12, 17:00 MSK</div>
      </div>
      <div className="mt-1.5 space-y-1.5">
        {groups.map((g, i) => (
          <div
            key={g.name}
            className={`flex items-center justify-between rounded-xl px-3 py-2 text-[13px] text-[#e9eef3] ${i === 0 ? 'nm-press' : 'bg-white/[0.06]'}`}
          >
            <span>
              {g.name} · {g.time}
            </span>
            <span className={`tabular-nums ${g.filled >= g.cap ? 'text-[#7f91a4]' : ''}`}>
              {g.filled}/{g.cap}
              {g.filled >= g.cap ? ' · мест нет' : ''}
            </span>
          </div>
        ))}
        <div className="grid grid-cols-2 gap-1.5 text-center text-[13px] text-[#e9eef3]">
          <span className="rounded-xl bg-white/[0.06] py-2">🔄 Обновить</span>
          <span className="rounded-xl bg-white/[0.06] py-2">Не сможем сыграть</span>
        </div>
      </div>
    </div>
  );
}

/** Лобби заполняются: сегменты слотов набираются, у одной группы появляется «Слот закреплён». */
function RegistrationDemo() {
  const groups = [
    { name: 'Группа A', time: '18:00', filled: 15, cap: 18 },
    { name: 'Группа B', time: '21:00', filled: 18, cap: 18 },
    { name: 'Группа C', time: '18:00 · завтра', filled: 9, cap: 18 },
  ];
  return (
    <div className="nm-edge w-full max-w-md space-y-4 rounded-2xl p-5 shadow-lift">
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold">SEMI-FINAL · регистрация</span>
        <span className="text-xs text-muted">до 05/12, 17:00</span>
      </div>
      {groups.map((g, i) => (
        <div key={g.name} className="space-y-1.5">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-medium">
              {g.name} <span className="text-muted">{g.time}</span>
            </span>
            <span className={`tabular-nums ${g.filled >= g.cap ? 'text-white/50' : 'text-white/85'}`}>
              {g.filled}/{g.cap}
            </span>
          </div>
          <div className="relative h-2 overflow-hidden rounded-full bg-white/[0.07]">
            <span
              className={`nm-fill absolute inset-y-0 left-0 rounded-full ${g.filled >= g.cap ? 'bg-white/60' : 'bg-gradient-to-r from-accent to-accent-strong'}`}
              style={{ ['--w' as string]: `${(g.filled / g.cap) * 100}%`, ['--i' as string]: i }}
            />
          </div>
        </div>
      ))}
      <div className="nm-pop flex items-center gap-2 rounded-xl border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok" style={{ ['--i' as string]: 12 }}>
        <span aria-hidden>✓</span> Black Ravens: слот закреплён — Группа C
      </div>
    </div>
  );
}

function MiniStandings() {
  const rows = [
    { tag: 'BRV', name: 'Black Ravens', pts: 41, wwcd: 2 },
    { tag: 'KZW', name: 'Kazakh Wolves', pts: 37, wwcd: 0 },
    { tag: 'NF', name: 'Nightfall', pts: 34, wwcd: 1 },
    { tag: 'ZT', name: 'Zero Tolerance', pts: 30, wwcd: 0 },
  ];
  const bar = ['bg-gold', 'bg-[#C9CED6]', 'bg-[#C98A5A]', ''];
  return (
    <div className="nm-edge w-full max-w-[300px] overflow-hidden rounded-2xl shadow-lift">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2.5 text-xs text-muted">
        <span>Группа A</span>
        <span className="flex items-center gap-1.5 text-accent-text">
          <span className="h-1.5 w-1.5 animate-pulse-dot rounded-full bg-accent" />
          игра 3 из 4
        </span>
      </div>
      {rows.map((r, i) => (
        <div key={r.tag} className="nm-row-in relative flex items-center gap-3 border-b border-white/[0.04] px-4 py-2.5" style={{ ['--i' as string]: i + 4 }}>
          {bar[i] && <span aria-hidden className={`absolute inset-y-1.5 left-0 w-[3px] rounded-r ${bar[i]}`} />}
          <span className={`w-4 font-display text-xl font-black ${i === 0 ? 'text-gold' : 'text-white/70'}`}>{i + 1}</span>
          <span className="min-w-0 flex-1 truncate text-sm">
            <span className="text-white/50">{r.tag}</span> <span className="font-semibold">{r.name}</span>
          </span>
          {r.wwcd > 0 && <span className="rounded bg-gold/10 px-1 text-xs font-semibold text-gold">{r.wwcd}</span>}
          <span className={`font-display text-xl font-black ${i === 0 ? 'text-gold' : ''}`}>{r.pts}</span>
        </div>
      ))}
    </div>
  );
}

function ProofDemo() {
  const players = ['@ra1n', '@ghost_k', '@nightowl', '@k1ller'];
  const channels = ['@nevermore', '@pubg_cis', '@sponsor'];
  const ok = [
    [1, 1, 1],
    [1, 1, 1],
    [1, 0, 1],
    [1, 1, 1],
  ];
  let n = 0;
  return (
    <div className="nm-edge w-full max-w-md rounded-2xl p-4 shadow-lift">
      <div className="mb-3 flex items-center justify-between text-sm">
        <span className="font-semibold">Black Ravens</span>
        <span className="nm-pop rounded-md bg-ok/15 px-2 py-0.5 text-xs font-bold text-ok" style={{ ['--i' as string]: 14 }}>
          ✅ Проход засчитан
        </span>
      </div>
      <div className="grid grid-cols-[1fr_repeat(3,2.5rem)] gap-y-1.5 text-xs">
        <span />
        {channels.map((c) => (
          <span key={c} className="truncate text-center text-[10px] text-muted">
            {c.slice(1, 6)}
          </span>
        ))}
        {players.map((p, pi) => (
          <div key={p} className="contents">
            <span className="text-white/85">{p}</span>
            {channels.map((c, ci) => {
              const good = ok[pi]?.[ci] === 1;
              n += 1;
              return (
                <span key={c} className="flex justify-center">
                  <span
                    className={`nm-pop flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-bold ${good ? 'bg-ok/15 text-ok' : 'bg-danger/15 text-danger'}`}
                    style={{ ['--i' as string]: n }}
                  >
                    {good ? '✓' : '✕'}
                  </span>
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">@nightowl не подписан на @pubg_cis, но правило «минимум 3 из 4» команду пропускает.</p>
    </div>
  );
}

function StructureDemo() {
  const stages = [
    { name: 'QUALIFICATIONS', groups: 12, note: '18:00 и 21:00 каждый день' },
    { name: 'SEMI-FINAL', groups: 2, note: 'топ-3 из группы' },
    { name: 'FINAL', groups: 1, note: '5 игр, 17:00' },
  ];
  return (
    <div className="w-full max-w-md space-y-0">
      {stages.map((s, i) => (
        <div key={s.name}>
          <div className="nm-edge nm-row-in flex items-center gap-4 rounded-2xl p-4 shadow-card" style={{ ['--i' as string]: i * 3 }}>
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-lg font-black ${i === stages.length - 1 ? 'bg-accent' : 'border border-accent/50 text-accent-text'}`}>
              {i === stages.length - 1 ? '★' : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-display text-xl font-black leading-none">{s.name}</div>
              <div className="mt-1 text-xs text-muted">{s.note}</div>
            </div>
            <span className="font-display text-2xl font-black text-white/80">
              {s.groups}
              <span className="ml-1 text-xs font-medium text-muted">гр.</span>
            </span>
          </div>
          {i < stages.length - 1 && (
            <div className="flex h-9 items-center pl-[1.65rem]">
              <span aria-hidden className="h-full w-px bg-gradient-to-b from-accent/70 to-accent/10" />
              <span className="nm-pop ml-4 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-0.5 text-xs font-semibold" style={{ ['--i' as string]: i * 3 + 2 }}>
                ↓ {i === 0 ? '36' : '18'} команд
              </span>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function LobbyDemo() {
  return (
    <div className="w-full max-w-sm space-y-2">
      <div className="nm-row-in rounded-2xl rounded-tl-md border border-white/10 bg-[#182533] p-4 text-[13px] leading-relaxed text-[#e9eef3] shadow-lift" style={{ ['--i' as string]: 2 }}>
        <div className="text-[#7f91a4]">за 15 минут до старта</div>
        <div className="mt-1">
          🔑 <b>Winter Cup · Группа A · игра 1</b>
        </div>
        <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <span className="text-[#7f91a4]">ID</span>
          <span className="font-mono tracking-wider">4815162</span>
          <span className="text-[#7f91a4]">Пароль</span>
          <span className="font-mono tracking-[0.3em]">••••</span>
        </div>
      </div>
      <div className="nm-row-in flex items-center gap-2 pl-2 text-xs text-muted" style={{ ['--i' as string]: 6 }}>
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ok/15 text-ok">✓</span>
        Доставлено 18 капитанам, в общий чат пароль не попадает
      </div>
    </div>
  );
}

/* ---------------------------------- Страница ---------------------------------- */

function Feature({ title, text, points, children, flip = false }: { title: string; text: string; points: string[]; children: React.ReactNode; flip?: boolean }) {
  return (
    <UiReveal className="grid items-center gap-10 md:grid-cols-2 md:gap-16">
      <div className={`space-y-4 ${flip ? 'md:order-2' : ''}`}>
        <h3 className="font-display text-display-md font-black">{title}</h3>
        <p className="max-w-md text-base leading-relaxed text-white/75">{text}</p>
        <ul className="space-y-2">
          {points.map((p) => (
            <li key={p} className="flex gap-3 text-sm text-white/80">
              <span aria-hidden className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
              {p}
            </li>
          ))}
        </ul>
      </div>
      <div className={`flex justify-center ${flip ? 'md:order-1' : ''}`}>{children}</div>
    </UiReveal>
  );
}

const EXTRAS = [
  { title: 'Мини-приложение в Telegram', text: 'Капитан регистрирует команду, смотрит свои матчи и профиль — не выходя из Telegram.' },
  { title: 'Мастер структуры', text: 'Квалификация → полуфинал → финал одним нажатием: группы, время игр и правила проходки.' },
  { title: 'Резерв без ручной работы', text: 'Отказалась команда или не успела — место уходит следующей, бот сам присылает приглашение.' },
  { title: 'Новости и анонсы', text: 'Пишите новости турнира — они появятся на его странице и в общей ленте.' },
  { title: 'Судьи и помощники', text: 'Выдавайте ровно те права, что нужны: результаты, слоты, лобби. Всё пишется в журнал.' },
  { title: 'Поиск Ctrl+K', text: 'Любой турнир или группа в два нажатия — когда идёт десять групп за вечер.' },
];

const FAQ = [
  { q: 'Сколько это стоит?', a: 'Работа на площадке — по подписке для организатора. Стоимость зависит от объёма турниров: напишите нам, расскажите, сколько групп в месяц, — предложим вариант.' },
  { q: 'Нужен ли свой бот?', a: 'Нет. Бот площадки добавляется в чат турнира и становится администратором — команды управления работают только у вас и ваших судей.' },
  { q: 'Можно таблицы в нашем фирменном стиле?', a: 'Да. Загружаете свой фон и шрифты, размечаете строки и колонки — картинка итогов собирается сама после каждой игры.' },
  { q: 'Игрокам нужно регистрироваться на сайте?', a: 'Нет. Капитаны работают в Telegram: приглашение приходит в личку, группа выбирается кнопкой или в мини-приложении.' },
  { q: 'Что с безопасностью?', a: 'Пароли лобби хранятся отдельно и уходят только капитанам в личку. У каждой роли свои права, вход защищён от перебора, все действия записываются в журнал.' },
  { q: 'Можно перенести текущий турнир?', a: 'Да: команды добавляются в библиотеку, стадии и группы создаются мастером структуры. С переносом поможем.' },
];

export default async function OrganizersPage() {
  const contact = getServerEnv().PUBLIC_CONTACT_URL ?? null;
  const [tournaments, teams] = await Promise.all([listPublicTournaments(100), listPublicTeams(500)]);
  const primary = contact ? { href: contact, label: 'Написать нам', external: true } : { href: '/login', label: 'Войти в панель', external: false };

  return (
    <div className="space-y-28 pb-8">
      {/* Первый экран */}
      <section className="relative grid items-center gap-12 pt-4 lg:grid-cols-[1fr_1fr] lg:pt-10">
        <div aria-hidden className="pointer-events-none absolute -left-40 -top-24 -z-10 h-[420px] w-[420px] rounded-full bg-accent/20 blur-[120px]" />
        <div className="space-y-7">
          <p className="animate-rise text-sm font-semibold text-white/70">Площадка для организаторов турниров PUBG Mobile</p>
          <h1 className="animate-rise font-display text-[clamp(3rem,6.2vw,5.75rem)] font-black leading-[0.9] [animation-delay:80ms]">
            Проводите турниры, а&nbsp;не&nbsp;таблицы
          </h1>
          <p className="max-w-xl animate-rise text-lg leading-relaxed text-white/75 [animation-delay:160ms]">
            Капитаны регистрируются кнопкой в Telegram, бот проверяет подписки, таблицы и картинки итогов собираются сами. Вы занимаетесь турниром — рутину Nevermore берёт на себя.
          </p>
          <div className="flex animate-rise flex-wrap gap-3 [animation-delay:240ms]">
            {primary.external ? (
              <a href={primary.href} target="_blank" rel="noopener noreferrer" className={uiButtonClass('primary', 'min-h-12 px-7 text-base')}>
                {primary.label}
              </a>
            ) : (
              <Link href={primary.href} className={uiButtonClass('primary', 'min-h-12 px-7 text-base')}>
                {primary.label}
              </Link>
            )}
            <Link href="/events" className={uiButtonClass('ghost', 'min-h-12 px-6 text-base')}>
              Посмотреть турниры
            </Link>
          </div>
        </div>
        <div className="relative flex min-h-[460px] animate-fade-in items-center justify-center [animation-delay:200ms]">
          <div aria-hidden className="absolute h-80 w-80 rounded-full bg-accent/20 blur-[90px]" />
          <div className="relative flex flex-col items-center gap-4 sm:block">
            <div className="sm:-translate-x-6">
              <BotInviteDemo />
            </div>
            <div className="sm:absolute sm:-bottom-32 sm:-right-6 lg:-right-10">
              <MiniStandings />
            </div>
          </div>
        </div>
      </section>

      {(tournaments.length > 0 || teams.length > 0) && (
        <section aria-label="Площадка сейчас" className="grid grid-cols-2 gap-6 border-y border-white/[0.06] py-8 md:grid-cols-4">
          {[
            { v: tournaments.length, l: pluralRu(tournaments.length, ['турнир на сайте', 'турнира на сайте', 'турниров на сайте']) },
            { v: tournaments.filter((t) => t.phase === 'live').length, l: 'идут сейчас' },
            { v: teams.length, l: pluralRu(teams.length, ['команда', 'команды', 'команд']) },
            { v: tournaments.reduce((n, t) => n + t.slotsFilled, 0), l: 'мест занято в текущих стадиях' },
          ].map((s) => (
            <div key={s.l} className="space-y-1">
              <div className="nm-count font-display text-display-md font-black leading-none" style={{ ['--nm-num' as string]: s.v }} aria-hidden />
              <span className="sr-only">{s.v}</span>
              <div className="text-sm text-muted">{s.l}</div>
            </div>
          ))}
        </section>
      )}

      <section className="space-y-24">
        <Feature
          title="Регистрация — кнопкой в Telegram"
          text="Команда прошла дальше — капитан получает приглашение со всеми группами и живой занятостью. Нажал — слот закреплён, в панели появилась отметка."
          points={['Смена группы до дедлайна, «мест нет» видно сразу', 'Не ответил вовремя — место уходит резерву', 'То же самое в мини-приложении']}
        >
          <RegistrationDemo />
        </Feature>
        <Feature
          flip
          title="Пруфы подписок — за секунды"
          text="Капитан пишет состав в тему пруфов, бот проверяет каждого игрока по каждому каналу и отвечает отчётом. Один аккаунт — одна команда на турнир."
          points={['Правило «минимум N из M» для своих спонсоров', 'Перепроверка перед стартом группы', 'Спорное решает судья в панели']}
        >
          <ProofDemo />
        </Feature>
        <Feature
          title="Сетка турнира за минуту"
          text="Выберите формат — мастер создаст стадии, группы со временем игр и правила проходки. Шаблоны вечер 18:00 и ночь 21:00 уже есть, свои добавляются в два поля."
          points={['Видно, хватает ли мест на каждом шаге', 'Таблица и прогноз к концу стадии', 'Проходка с журналом и откатом в один клик']}
        >
          <StructureDemo />
        </Feature>
        <Feature
          flip
          title="Лобби без утечек"
          text="ID и пароль вы вводите один раз — капитаны получают их в личку за 15 минут до старта. В общем чате пароль не появляется, сообщение с ним бот сразу удаляет."
          points={['Кто не запустил бота — получит после «Старт»', 'Отложенная отправка и повтор при сбоях', 'Права на лобби можно выдать помощнику']}
        >
          <LobbyDemo />
        </Feature>
      </section>

      <section className="space-y-8">
        <h2 className="nm-h2">И ещё</h2>
        <UiReveal className="grid gap-px overflow-hidden rounded-[22px] border border-white/[0.06] bg-white/[0.06] sm:grid-cols-2 lg:grid-cols-3">
          {EXTRAS.map((e, i) => (
            <div key={e.title} className="nm-row-in bg-bg p-6 transition-colors hover:bg-[#100c10]" style={{ ['--i' as string]: i * 2 }}>
              <h3 className="font-display text-xl font-extrabold">{e.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{e.text}</p>
            </div>
          ))}
        </UiReveal>
      </section>

      <section className="space-y-8">
        <h2 className="nm-h2">Как начать</h2>
        <ol className="grid gap-6 md:grid-cols-4">
          {[
            ['Напишите нам', 'Расскажите о турнирах — выдадим аккаунт организатора.'],
            ['Создайте турнир', 'Мастер структуры соберёт стадии и группы со временем.'],
            ['Добавьте бота в чат', 'Сделайте администратором, отправьте /teamlist и /id в нужных темах.'],
            ['Откройте регистрацию', 'Капитаны получат приглашения, таблицы обновятся сами.'],
          ].map(([t, d], i) => (
            <li key={t} className="relative space-y-2 border-t border-white/10 pt-5">
              <span aria-hidden className="absolute -top-px left-0 h-px w-10 bg-accent" />
              <span className="font-display text-display-sm font-black text-white/25">{String(i + 1).padStart(2, '0')}</span>
              <h3 className="font-display text-xl font-extrabold">{t}</h3>
              <p className="text-sm leading-relaxed text-muted">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-10 lg:grid-cols-[1fr_1.4fr]">
        <h2 className="nm-h2">Частые вопросы</h2>
        <div className="divide-y divide-white/[0.06] border-y border-white/[0.06]">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-1">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-base font-semibold transition-colors hover:text-white">
                {f.q}
                <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/15 text-muted transition duration-300 group-open:rotate-45 group-open:border-accent group-open:text-accent-text">
                  +
                </span>
              </summary>
              <p className="animate-slide-down pb-5 pr-10 text-sm leading-relaxed text-white/75">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="nm-edge relative isolate overflow-hidden rounded-[28px] px-6 py-14 text-center shadow-lift md:py-20">
        <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-br from-accent-deep/70 via-bg to-bg" />
        <h2 className="mx-auto max-w-2xl font-display text-display-lg font-black">Следующий турнир — уже на Nevermore</h2>
        <p className="mx-auto mt-4 max-w-lg text-base leading-relaxed text-white/75">Покажем панель на вашем турнире и поможем перенести команды. Первый запуск — вместе с вами.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {primary.external ? (
            <a href={primary.href} target="_blank" rel="noopener noreferrer" className={uiButtonClass('primary', 'min-h-12 px-8 text-base')}>
              {primary.label}
            </a>
          ) : (
            <Link href={primary.href} className={uiButtonClass('primary', 'min-h-12 px-8 text-base')}>
              {primary.label}
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
