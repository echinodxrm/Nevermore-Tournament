'use client';

import { useState, useTransition } from 'react';
import { setAdventNotifyAction } from '@/features/advent/advent.actions';

/** Напоминание в боте «открылся новый день». */
export function AdventNotifyToggle({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <input
        type="checkbox"
        className="h-5 w-5 accent-accent"
        checked={on}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          setOn(next);
          start(async () => {
            const r = await setAdventNotifyAction({ notify: next });
            if (!r.ok) setOn(!next);
          });
        }}
      />
      Напоминать в боте, когда открывается новый день
    </label>
  );
}
