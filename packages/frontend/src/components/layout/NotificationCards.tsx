import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { NotificationRecord } from '@zercade-dev/narn-shared';
import { useNotificationStore } from '../../stores/notification-store.js';
import { useProjectStore } from '../../stores/project-store.js';
import { entriesIn, newCards, type KnownEntries } from '../../lib/notification-cards.js';
import {
  notificationContextFromStores,
  presentNotification,
} from '../../lib/notification-presentation.js';
import type { Translate } from '../../lib/log-presentation/types.js';
import { toast } from '../../lib/toast.js';

/** Longer than other cards, because nobody is waiting for these. */
const SHOWN_MS = 10_000;

/**
 * Shows a card for each notification that comes in while the page is open. Not for
 * what was there when it was opened, and only for problems while the notifications
 * panel is open.
 */
export function NotificationCards() {
  const { t } = useTranslation(['account', 'logs', 'strings']);
  const notifications = useNotificationStore((s) => s.notifications);
  const loaded = useNotificationStore((s) => s.loaded);
  const known = useRef<KnownEntries | null>(null);

  useEffect(() => {
    if (!loaded) return;
    const before = known.current;
    known.current = entriesIn(notifications);
    if (!before) return;
    const { panelOpen, markRead } = useNotificationStore.getState();
    const present = (n: NotificationRecord) => {
      const { projects, activeProjectId } = useProjectStore.getState();
      const context = notificationContextFromStores(projects, activeProjectId);
      return presentNotification(n, t as Translate, context);
    };
    for (const n of newCards(notifications, before, panelOpen)) {
      const { title, body, tone, actions } = present(n);
      const action = actions.find(({ disabled }) => !disabled);
      toast[tone](title, {
        id: n.id,
        description: body || undefined,
        duration: SHOWN_MS,
        action: action && {
          label: action.label,
          onClick: () => {
            // Another project can be open by now.
            present(n)
              .actions.find(({ id }) => id === action.id)
              ?.run();
            void markRead(n.id);
          },
        },
      });
    }
  }, [notifications, loaded, t]);

  return null;
}
