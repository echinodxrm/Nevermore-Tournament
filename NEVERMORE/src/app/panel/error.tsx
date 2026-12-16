'use client';

import { StateError } from '@/components/states/StateError';

export default function PanelError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <StateError text="Не удалось загрузить раздел. Если ошибка повторяется, сообщите владельцу платформы." onRetry={reset} />;
}
