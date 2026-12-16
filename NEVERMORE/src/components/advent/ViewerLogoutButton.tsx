'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { viewerLogoutAction } from '@/features/viewer/viewer.actions';

export function ViewerLogoutButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await viewerLogoutAction();
          router.refresh();
        })
      }
      className="text-sm text-muted underline-offset-4 hover:text-white hover:underline"
    >
      Выйти
    </button>
  );
}
