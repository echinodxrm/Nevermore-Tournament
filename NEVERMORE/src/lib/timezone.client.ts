/** Часовой пояс зрителя на сайте: «авто» (браузер) или выбранный вручную (localStorage). */
export const TZ_KEY = 'nm-tz';
export const TZ_EVENT = 'nm-tz-change';

export const TZ_CHOICES: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'Авто (как на устройстве)' },
  { value: 'Europe/Kaliningrad', label: 'Калининград (UTC+2)' },
  { value: 'Europe/Moscow', label: 'Москва (UTC+3)' },
  { value: 'Europe/Minsk', label: 'Минск (UTC+3)' },
  { value: 'Europe/Kyiv', label: 'Киев' },
  { value: 'Europe/Samara', label: 'Самара (UTC+4)' },
  { value: 'Asia/Baku', label: 'Баку (UTC+4)' },
  { value: 'Asia/Yekaterinburg', label: 'Екатеринбург (UTC+5)' },
  { value: 'Asia/Tashkent', label: 'Ташкент (UTC+5)' },
  { value: 'Asia/Almaty', label: 'Алматы / Астана (UTC+5)' },
  { value: 'Asia/Bishkek', label: 'Бишкек (UTC+6)' },
  { value: 'Asia/Omsk', label: 'Омск (UTC+6)' },
  { value: 'Asia/Novosibirsk', label: 'Новосибирск (UTC+7)' },
  { value: 'Asia/Krasnoyarsk', label: 'Красноярск (UTC+7)' },
  { value: 'Asia/Irkutsk', label: 'Иркутск (UTC+8)' },
  { value: 'Asia/Vladivostok', label: 'Владивосток (UTC+10)' },
];

export function readTimeZone(): string {
  try {
    const v = window.localStorage.getItem(TZ_KEY);
    if (v && TZ_CHOICES.some((c) => c.value === v)) return v;
  } catch {
    // хранилище недоступно (приватный режим, встроенный браузер)
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function saveTimeZone(value: string): void {
  try {
    if (value) window.localStorage.setItem(TZ_KEY, value);
    else window.localStorage.removeItem(TZ_KEY);
  } catch {
    // не сохранилось — выбор действует до перезагрузки
  }
  window.dispatchEvent(new Event(TZ_EVENT));
}
