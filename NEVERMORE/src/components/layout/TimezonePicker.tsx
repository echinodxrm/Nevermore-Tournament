'use client';

import { useEffect, useState } from 'react';
import { saveTimeZone, TZ_CHOICES, TZ_KEY } from '@/lib/timezone.client';

/** Выбор часового пояса в подвале: время игр на сайте всегда в МСК, рядом — время в выбранном поясе. */
export function TimezonePicker() {
  const [value, setValue] = useState('');
  useEffect(() => {
    try {
      setValue(window.localStorage.getItem(TZ_KEY) ?? '');
    } catch {
      setValue('');
    }
  }, []);
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      <span>Часовой пояс</span>
      <select
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          saveTimeZone(e.target.value);
        }}
        className="rounded-xl border border-line bg-raised px-2.5 py-1.5 text-sm text-white focus:border-accent focus:outline-none"
      >
        {TZ_CHOICES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}
