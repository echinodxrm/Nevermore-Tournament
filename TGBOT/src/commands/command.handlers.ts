import type { BotContext, Keyboard } from '../updates/bot-context.types.ts';
import type { TgMessage } from '../telegram/telegram-update.schemas.ts';
import { threadOf } from '../telegram/telegram-update.schemas.ts';
import { bold, code, escapeHtml } from '../telegram/telegram-html.helpers.ts';
import { deleteUserMessage, replyTo } from '../updates/replies.service.ts';
import { miniAppLinkIfReady } from '../registration/registration.handlers.ts';
import { runBackupOnce } from '../backup/backup.service.ts';
import { hashLinkCode, normalizeLinkCode } from '../security/link-code.crypto.ts';
import { encodeCallback } from './callback-data.codec.ts';
import type { ParsedCommand } from './command.parser.ts';
import { handleLoginStart, showAdvent } from './advent.handlers.ts';
import { handleAutoregCommand, handleProofCommand, handleRecheckCommand } from '../proof/proof.handlers.ts';
import { handleClearCommand } from '../chat/clear.handlers.ts';
import { handlePaymentsCommand } from '../payments/payment.handlers.ts';
import { cancelTemplateCapture, handleTemplateCommand } from '../templates/template.handlers.ts';
import { resumePendingProofs } from '../proof/proof.service.ts';
import {
  appUnavailableText,
  groupHelpText,
  homeLinks,
  organizerChatSetupText,
  organizerHomeKeyboard,
  organizerHomeText,
  playerHelpText,
  playerHomeKeyboard,
  playerHomeText,
} from '../render/home.renderer.ts';
import { syncPersonalMenu } from './menu.service.ts';

/**
 * Команды бота (6.2–6.4, 6.9). Права проверяются на сервере при каждом вызове:
 * привязка Telegram к аккаунту панели + администратор чата + право в турнире (RPC bot_actor_access).
 */
const PURPOSE_LABELS: Record<string, string> = {
  teamlist: 'список команд',
  lobby: 'ID и пароль лобби',
  proof: 'пруфы',
  results: 'результаты',
  banner: 'баннеры',
  general: 'общая',
};

function isGroupChat(m: TgMessage): boolean {
  return m.chat.type === 'group' || m.chat.type === 'supergroup';
}

/** Общая проверка для команд управления в чате. null — можно продолжать. */
async function guardManager(ctx: BotContext, m: TgMessage): Promise<string | null> {
  if (!m.from) return 'Не удалось определить отправителя';
  if (!isGroupChat(m)) return 'Эта команда работает в чате или теме турнира';
  if (!(await ctx.data.isLinked(m.from.id))) {
    return `Сначала привяжите аккаунт: откройте «Профиль» на сайте и отправьте мне в личные сообщения ${code('/link КОД')}`;
  }
  if (!(await ctx.admins.isAdmin(m.chat.id, m.from.id))) return 'Команда доступна только администраторам этого чата';
  return null;
}

export function tournamentsKeyboard(items: Array<{ id: string; title: string }>, action: 'tl_t' | 'id_t' | 'rp_t'): Keyboard {
  return items.map((t) => [{ text: t.title.slice(0, 60), callback_data: encodeCallback(action, t.id) }]);
}

export function groupsKeyboard(items: Array<{ id: string; name: string; stageName: string }>, action: 'tl_g' | 'id_g'): Keyboard {
  const rows: Keyboard = [];
  for (let i = 0; i < items.length && rows.length < 15; i += 2) {
    rows.push(
      items.slice(i, i + 2).map((g) => ({ text: `${g.stageName} · ${g.name}`.slice(0, 60), callback_data: encodeCallback(action, g.id) })),
    );
  }
  return rows;
}

export async function handleCommand(ctx: BotContext, m: TgMessage, cmd: ParsedCommand): Promise<void> {
  const thread = threadOf(m);
  const from = m.from;
  if (!from || from.is_bot) return;

  switch (cmd.name) {
    case 'start': {
      if (m.chat.type !== 'private') return;
      await ctx.data.touchTgUser(from, true);
      const requeued = await ctx.data.requeueNeedsStart(from.id);
      // Человек был ⏳ в заявке /proof — теперь его ID известен, досчитываем
      const resumed = await resumePendingProofs(ctx, from.username);
      // Глубокие ссылки: t.me/<бот>?start=login_… (вход на сайт) и ?start=advent
      if (await handleLoginStart(ctx, m, cmd.args[0])) return;
      if (cmd.args[0] === 'advent') return showAdvent(ctx, m);
      const organizer = await ctx.data.isLinked(from.id);
      await syncPersonalMenu(ctx, from.id, organizer);
      const links = homeLinks(ctx.env);
      const notes = { requeued, resumed };
      if (organizer) await replyTo(ctx, m, null, organizerHomeText(from.first_name, notes), organizerHomeKeyboard(links));
      else await replyTo(ctx, m, null, playerHomeText(from.first_name, notes), playerHomeKeyboard(links));
      return;
    }
    case 'help': {
      const organizer = await ctx.data.isLinked(from.id);
      if (m.chat.type === 'private') {
        await replyTo(ctx, m, null, organizer ? organizerChatSetupText() : playerHelpText());
        return;
      }
      // В группе отвечаем только организатору: иначе /help превращается в способ спамить в чат
      const manager = organizer && (await ctx.admins.isAdmin(m.chat.id, from.id));
      if (!manager) return;
      await replyTo(ctx, m, thread, groupHelpText(true));
      return;
    }
    case 'app': {
      if (m.chat.type !== 'private') return;
      const links = homeLinks(ctx.env);
      if (!links.miniApp) return replyTo(ctx, m, null, appUnavailableText());
      await replyTo(ctx, m, null, 'Регистрация команды, ближайшие матчи и профиль игрока:', [[{ text: '📱 Открыть приложение', url: links.miniApp }]]);
      return;
    }
    case 'newtour':
    case 'transfer': {
      // Создание и перенос турнира — в Mini App организатора (там формат, даты и проверка разбора)
      if (m.chat.type !== 'private') return;
      if (!(await ctx.data.isLinked(from.id))) {
        await replyTo(ctx, m, null, 'Создавать турниры могут организаторы. Привяжите Telegram: «Профиль» на сайте → код → /link КОД.');
        return;
      }
      const link = miniAppLinkIfReady(ctx.env, cmd.name === 'newtour' ? 'org_new' : 'org_transfer');
      if (!link) return replyTo(ctx, m, null, appUnavailableText());
      await replyTo(
        ctx,
        m,
        null,
        cmd.name === 'newtour'
          ? 'Новый турнир за минуту: название, фонд, первый день и формат — стадии, группы и время игр создадутся сами.'
          : 'Перенос турнира: вставьте анонс (название, фонд, стадии, группы, время) — ИИ разберёт, вы проверите и создадите черновик. Повторный перенос не создаст дубль.',
        [[{ text: cmd.name === 'newtour' ? '＋ Создать турнир' : '↪ Перенести турнир', url: link }]],
      );
      return;
    }
    case 'reglink': {
      // Ссылки на регистрацию для чата турнира: приложение и страницы опубликованных турниров
      const denied = await guardManager(ctx, m);
      if (denied) return replyTo(ctx, m, thread, denied);
      const own = await ctx.data.listTournaments(from.id, 'telegram.publish');
      const published = await ctx.data.publishedTournaments(own.map((t) => t.id));
      const links = homeLinks(ctx.env);
      const rows: Array<Array<{ text: string; url: string }>> = [];
      if (links.miniApp) rows.push([{ text: '📱 Регистрация в приложении', url: links.miniApp }]);
      if (links.site) for (const t of published.slice(0, 6)) rows.push([{ text: `🏆 ${t.title}`.slice(0, 60), url: `${links.site}/events/${t.slug}` }]);
      if (!rows.length) return replyTo(ctx, m, thread, 'Нет опубликованных турниров и не настроен адрес приложения.');
      await replyTo(ctx, m, thread, '📝 Регистрация на турнир: откройте приложение или страницу турнира 👇', rows);
      return;
    }
    case 'backup': {
      // Бэкап прямо сейчас — только владельцу платформы, только в личке
      if (m.chat.type !== 'private') return;
      if (!(await ctx.data.ownerTelegramIds()).includes(from.id)) return;
      await replyTo(ctx, m, null, '⏳ Делаю бэкап…');
      try {
        const r = await runBackupOnce(ctx);
        const where = [r.sent ? 'отправлен сюда' : null, r.savedTo ? 'сохранён в папку BACKUP_DIR' : null].filter(Boolean).join(' и ') || 'создан, но не отправлен (проверьте BACKUP_SEND_TELEGRAM и BACKUP_DIR)';
        await replyTo(ctx, m, null, `✅ Бэкап ${where}: таблиц ${r.tables}, строк ${r.rows}.`);
      } catch {
        await replyTo(ctx, m, null, '❌ Бэкап не получился — подробности в логах бота.');
      }
      return;
    }
    case 'settings': {
      if (m.chat.type !== 'private') return;
      const pref = await ctx.data.deliveryPref(from.id);
      await replyTo(
        ctx,
        m,
        null,
        `Куда присылать информацию после регистрации команды:\n\n${pref === 'bot' ? '● ' : '○ '}Всё в бот — группа, слот, время и тимлист\n${pref === 'chat' ? '● ' : '○ '}Ссылкой на капчат турнира (если организатор его указал)`,
        [[{ text: 'Всё в бот', callback_data: 'dp:bot' }, { text: 'Ссылка на капчат', callback_data: 'dp:chat' }]],
      );
      return;
    }
    case 'panel': {
      if (m.chat.type !== 'private') return;
      if (!(await ctx.data.isLinked(from.id))) {
        await replyTo(ctx, m, null, 'Панель — для организаторов турниров. Если вы организатор, привяжите Telegram: «Профиль» на сайте → код → /link КОД.');
        return;
      }
      const links = homeLinks(ctx.env);
      if (!links.site) return replyTo(ctx, m, null, `Панель открывается на сайте: ${escapeHtml(ctx.env.APP_BASE_URL)}/panel`);
      await replyTo(ctx, m, null, 'Турниры, группы, результаты и настройки бота:', [[{ text: '🛠 Открыть панель', url: `${links.site}/panel` }]]);
      return;
    }
    case 'advent': {
      if (m.chat.type !== 'private') {
        await replyTo(ctx, m, thread, 'Адвент открывается в личных сообщениях бота: напишите мне /advent');
        return;
      }
      await ctx.data.touchTgUser(from, true);
      await showAdvent(ctx, m);
      return;
    }
    case 'link': {
      if (m.chat.type !== 'private') {
        // Код в общем чате мог увидеть кто угодно: сообщение удаляем, код не принимаем
        await deleteUserMessage(ctx, m.chat.id, m.message_id);
        await replyTo(ctx, m, thread, 'Отправляйте /link только мне в личные сообщения. Этот код больше не используйте — получите новый в профиле на сайте.');
        return;
      }
      await ctx.data.touchTgUser(from, true);
      const normalized = normalizeLinkCode(cmd.args.join(''));
      if (!normalized) {
        await replyTo(ctx, m, null, `Формат: ${code('/link ABCD-EFGH')}. Код — в «Профиле» на сайте, действует 10 минут.`);
        return;
      }
      const res = await ctx.data.consumeLinkCode(hashLinkCode(normalized), from.id, from.username ?? null);
      const messages: Record<string, string> = {
        code_invalid_or_expired: 'Код неверный или истёк. Получите новый в «Профиле» на сайте.',
        account_inactive: 'Аккаунт на сайте отключён. Обратитесь к владельцу платформы.',
        telegram_linked_to_other_account: 'Этот Telegram уже привязан к другому аккаунту. Сначала /unlink.',
        invalid_input: 'Код не распознан.',
      };
      if (!res.ok) {
        await replyTo(ctx, m, null, messages[res.error ?? ''] ?? 'Не получилось. Попробуйте ещё раз.');
        return;
      }
      await syncPersonalMenu(ctx, from.id, true);
      await replyTo(ctx, m, null, `✅ ${bold('Готово')}\n\n${organizerHomeText(from.first_name, { requeued: 0, resumed: 0 })}`, organizerHomeKeyboard(homeLinks(ctx.env)));
      return;
    }
    case 'unlink': {
      if (m.chat.type !== 'private') return;
      const user = await ctx.data.unlink(from.id);
      await syncPersonalMenu(ctx, from.id, false);
      await replyTo(
        ctx,
        m,
        null,
        user ? 'Telegram отвязан от аккаунта организатора. Команды управления в чатах больше не работают, меню — как у игрока.' : 'Этот Telegram не был привязан к аккаунту организатора.',
      );
      return;
    }
    case 'status': {
      const denied = await guardManager(ctx, m);
      if (denied) return replyTo(ctx, m, thread, denied);
      const bindings = await ctx.data.bindingsForThread(m.chat.id, thread);
      if (bindings.length === 0) {
        await replyTo(ctx, m, thread, 'К этой теме ничего не привязано. /teamlist — список команд, /id — ID и пароли лобби.');
        return;
      }
      const lines = bindings.map(
        (b) => `• ${escapeHtml(PURPOSE_LABELS[b.purpose] ?? b.purpose)}: ${escapeHtml(b.tournaments?.title ?? '—')}${b.groups ? ` · ${escapeHtml(b.groups.name)}` : ' · весь турнир'}`,
      );
      await replyTo(ctx, m, thread, [bold('Привязки этой темы'), ...lines].join('\n'));
      return;
    }
    case 'teamlist': {
      const denied = await guardManager(ctx, m);
      if (denied) return replyTo(ctx, m, thread, denied);
      const tournaments = await ctx.data.listTournaments(from.id, 'telegram.publish');
      if (tournaments.length === 0) {
        await replyTo(ctx, m, thread, 'Нет активных турниров, где вам можно публиковать в Telegram.');
        return;
      }
      if (tournaments.length === 1) {
        const only = tournaments[0] as { id: string; title: string };
        const groups = await ctx.data.listGroups(only.id);
        if (groups.length === 0) return replyTo(ctx, m, thread, `В турнире ${bold(only.title)} пока нет групп.`);
        await replyTo(ctx, m, thread, `${bold(only.title)}\nВыберите группу — список появится в этой теме:`, groupsKeyboard(groups, 'tl_g'));
        return;
      }
      await replyTo(ctx, m, thread, 'Выберите турнир:', tournamentsKeyboard(tournaments, 'tl_t'));
      return;
    }
    case 'results': {
      const denied = await guardManager(ctx, m);
      if (denied) return replyTo(ctx, m, thread, denied);
      const tournaments = await ctx.data.listTournaments(from.id, 'telegram.publish');
      if (tournaments.length === 0) return replyTo(ctx, m, thread, 'Нет активных турниров, где вам можно публиковать в Telegram.');
      await replyTo(ctx, m, thread, 'Сюда будут приходить итоги после каждой опубликованной игры. Выберите турнир:', tournamentsKeyboard(tournaments, 'rp_t'));
      return;
    }
    case 'proof': {
      await handleProofCommand(ctx, m, cmd.args, await guardManager(ctx, m));
      return;
    }
    case 'recheck': {
      await handleRecheckCommand(ctx, m, await guardManager(ctx, m));
      return;
    }
    case 'autoreg': {
      await handleAutoregCommand(ctx, m, await guardManager(ctx, m));
      return;
    }
    case 'payments':
    case 'payouts': {
      await handlePaymentsCommand(ctx, m, cmd.args, await guardManager(ctx, m));
      return;
    }
    case 'clear': {
      await handleClearCommand(ctx, m, cmd.args, await guardManager(ctx, m));
      return;
    }
    case 'template': {
      await handleTemplateCommand(ctx, m, cmd.args);
      return;
    }
    case 'cancel': {
      if (m.chat.type !== 'private') return;
      await replyTo(ctx, m, null, cancelTemplateCapture(from.id) ? 'Отменено.' : 'Нечего отменять.');
      return;
    }
    case 'id': {
      const denied = await guardManager(ctx, m);
      if (denied) return replyTo(ctx, m, thread, denied);
      if (cmd.args.length === 0) {
        const tournaments = await ctx.data.listTournaments(from.id, 'lobby.edit');
        if (tournaments.length === 0) return replyTo(ctx, m, thread, 'Нет активных турниров, где вам можно вводить ID и пароли.');
        await replyTo(ctx, m, thread, 'Привязать эту тему для ID и паролей лобби. Выберите турнир:', tournamentsKeyboard(tournaments, 'id_t'));
        return;
      }
      await handleLobbyInput(ctx, m, thread, cmd.args);
      return;
    }
    default:
      // Нераспознанные команды в группах — без ответа (SEC-27)
      if (m.chat.type === 'private') await replyTo(ctx, m, null, 'Такой команды нет. /start — главное меню, /help — подсказки.');
  }
}

const ROOM_ID = /^[0-9A-Za-z_-]{3,32}$/;

/** «/id ROOM PASS [карта]» в теме, привязанной к группе: данные ближайшей игры группы. */
async function handleLobbyInput(ctx: BotContext, m: TgMessage, thread: number | null, args: string[]): Promise<void> {
  const from = m.from;
  if (!from) return;
  // Сообщение с паролем удаляем из чата сразу: в теме останется только оформленный пост бота
  await deleteUserMessage(ctx, m.chat.id, m.message_id);
  const [roomId, password, ...mapParts] = args;
  if (!roomId || !ROOM_ID.test(roomId) || (password !== undefined && (password.length < 1 || password.length > 32))) {
    await replyTo(ctx, m, thread, `Формат: ${code('/id ROOM_ID ПАРОЛЬ')} (карта — по желанию третьим словом).`);
    return;
  }
  const bindings = (await ctx.data.bindingsForThread(m.chat.id, thread)).filter((b) => b.purpose === 'lobby' && b.group_id);
  const binding = bindings[0];
  if (!binding?.group_id) {
    await replyTo(ctx, m, thread, 'Тема не привязана к группе. Сначала отправьте /id без параметров и выберите группу (или введите данные на сайте).');
    return;
  }
  const access = await ctx.data.access(from.id, binding.tournament_id, 'lobby.edit');
  if (!access.ok) return replyTo(ctx, m, thread, 'Недостаточно прав на ID и пароль в этом турнире.');
  if (access.subscription_active === false) return replyTo(ctx, m, thread, 'Подписка организатора истекла — отправка недоступна.');
  const match = await ctx.data.nearestMatch(binding.group_id);
  if (!match) return replyTo(ctx, m, thread, 'В группе нет несыгранных матчей.');
  const mapName = mapParts.join(' ').slice(0, 40) || null;
  await ctx.data.saveLobbyFromBot({
    matchId: match.id,
    tournamentId: match.tournament_id,
    roomId,
    password: password ?? null,
    telegramId: from.id,
    userId: access.user_id ?? null,
    mapName,
  });
  await ctx.data.enqueue({
    kind: 'lobby_publish',
    payload: { match_id: match.id, binding_id: binding.id },
    priority: 100,
    chatId: binding.chat_id,
    tournamentId: match.tournament_id,
    jitter: true,
    expiresAt: match.starts_at ? new Date(new Date(match.starts_at).getTime() + 3 * 3600_000).toISOString() : null,
    maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
    jitterMaxMs: ctx.env.BOT_JITTER_MAX_MS,
  });
  // Капитанам — те же ID и пароль в личку (за 15 минут до старта или сразу, если позже)
  const startMs = match.starts_at ? new Date(match.starts_at).getTime() : Date.now();
  const runAfter = new Date(Math.max(Date.now(), startMs - 15 * 60_000)).toISOString();
  for (const tg of await ctx.data.captainIdsOfGroup(binding.group_id)) {
    await ctx.data.enqueue({
      kind: 'lobby_dm',
      payload: { match_id: match.id, chat_id: tg },
      priority: 100,
      chatId: tg,
      recipient: tg,
      tournamentId: match.tournament_id,
      dedupeKey: `lobby_dm:${match.id}:${tg}`,
      runAfter,
      expiresAt: new Date(startMs + 3 * 3600_000).toISOString(),
      maxAttempts: ctx.env.BOT_MAX_ATTEMPTS,
      jitterMaxMs: 0,
    });
  }
}
