import type { BotData } from '../data/bot-data.service.ts';
import { logger } from '../lib/app-logger.logger.ts';
import { sleep } from '../lib/database.client.ts';

/**
 * Раз в минуту: если начался новый день адвента и напоминание ещё не разослано, база
 * ставит в очередь личные сообщения участникам (RPC advent_announce_due идемпотентна).
 */
export function startAdventAnnouncer(data: BotData, signal: AbortSignal, everyMs = 60_000): Promise<void> {
  return (async () => {
    while (!signal.aborted) {
      try {
        const n = await data.adventAnnounceDue();
        if (n > 0) logger.info('advent.announced', { jobs: n });
      } catch (error) {
        logger.error('advent.announce_failed', { error });
      }
      await sleep(everyMs, signal);
    }
  })();
}
