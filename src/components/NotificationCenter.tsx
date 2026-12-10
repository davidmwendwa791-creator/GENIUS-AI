import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Check, Settings2 } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  AppNotification,
  NotificationPreferences,
  UserProfile,
} from '../types/genius.ts';

interface NotificationCenterProps {
  user: UserProfile | null;
  onNavigate?: (href: string) => void;
}

interface FeedResponse {
  notifications: AppNotification[];
  unread: number;
  preferences: NotificationPreferences;
}

const CATEGORY_LABELS: Array<{ key: keyof NotificationPreferences; label: string }> = [
  { key: 'payment', label: 'Payments' },
  { key: 'subscription', label: 'Membership' },
  { key: 'security', label: 'Security' },
  { key: 'task', label: 'Tasks & builds' },
  { key: 'usage', label: 'Usage limits' },
  { key: 'system', label: 'Platform notices' },
];

const CATEGORY_TONE: Record<AppNotification['category'], string> = {
  payment: 'bg-[#F3E9DC] text-[#8A6B2F] dark:bg-[#3A2E28] dark:text-[#E8CEA0]',
  subscription: 'bg-[#F6E7EE] text-[#8C2F55] dark:bg-[#3A2430] dark:text-[#F0C6D8]',
  security: 'bg-[#FDECEC] text-[#9B2C2C] dark:bg-[#3A2323] dark:text-[#F3B4B4]',
  task: 'bg-[#EAF2EE] text-[#276749] dark:bg-[#243029] dark:text-[#A7D7BC]',
  usage: 'bg-[#EEF0FB] text-[#3B4C8C] dark:bg-[#262B3A] dark:text-[#B9C4EF]',
  system: 'bg-[#F1EEEA] text-[#4A4038] dark:bg-[#2C2622] dark:text-[#D9CCBE]',
};

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Date.now() - then;
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} d ago`;
  return new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' });
}

/**
 * Notification centre. The feed is served from real account state (payments,
 * membership changes, security events) — nothing is generated client-side.
 */
export function NotificationCenter({ user, onNavigate }: NotificationCenterProps) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [showPrefs, setShowPrefs] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setItems([]);
      setUnread(0);
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<FeedResponse>('/api/notifications');
      setItems(data.notifications || []);
      setUnread(data.unread || 0);
      setPrefs(data.preferences);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!user) return null;

  const markAllRead = async () => {
    try {
      const res = await apiFetch<{ readAt: string }>('/api/notifications/read', { method: 'POST' });
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnread(0);
      if (res?.readAt) {
        setItems((prev) => prev.map((n) => ({ ...n, read: n.createdAt <= res.readAt })));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update read state.');
    }
  };

  const togglePreference = async (key: keyof NotificationPreferences) => {
    const next = { ...(prefs || {}), [key]: !(prefs?.[key] ?? true) } as NotificationPreferences;
    setPrefs(next);
    try {
      const res = await apiFetch<{ preferences: NotificationPreferences }>(
        '/api/notifications/preferences',
        { method: 'PUT', body: JSON.stringify({ [key]: next[key] }) }
      );
      if (res?.preferences) setPrefs(res.preferences);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save notification preferences.');
      await load();
    }
  };

  const handleItemClick = (item: AppNotification) => {
    setOpen(false);
    if (item.href && onNavigate) onNavigate(item.href);
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void load();
        }}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        className="relative rounded-xl p-2 text-[#42352F] transition hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#302626]"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#B3325E] px-1 text-[10px] font-semibold leading-none text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] shadow-xl dark:border-[#42352F] dark:bg-[#211B1B]">
          <div className="flex items-center justify-between gap-2 border-b border-[#DFD2C1] px-3 py-2.5 dark:border-[#42352F]">
            <span className="text-sm font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
              Notifications
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowPrefs((v) => !v)}
                aria-pressed={showPrefs}
                className="rounded-lg p-1.5 text-[#6B5B4E] transition hover:bg-[#F3E9DC] dark:text-[#B9A99B] dark:hover:bg-[#302626]"
                aria-label="Notification preferences"
              >
                <Settings2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => void markAllRead()}
                disabled={unread === 0}
                className="rounded-lg p-1.5 text-[#6B5B4E] transition hover:bg-[#F3E9DC] disabled:opacity-40 dark:text-[#B9A99B] dark:hover:bg-[#302626]"
                aria-label="Mark all as read"
              >
                <Check className="h-4 w-4" />
              </button>
            </div>
          </div>

          {showPrefs && (
            <div className="border-b border-[#DFD2C1] bg-[#FBF6EF] px-3 py-2 dark:border-[#42352F] dark:bg-[#2A2222]">
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-[#8A7A6B] dark:text-[#A8998B]">
                Show me
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {CATEGORY_LABELS.map(({ key, label }) => {
                  const enabled = prefs?.[key] ?? true;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => void togglePreference(key)}
                      aria-pressed={enabled}
                      className={`rounded-lg border px-2 py-1 text-left text-[11px] transition ${
                        enabled
                          ? 'border-[#D8B77C] bg-[#F3E9DC] text-[#211B1B] dark:bg-[#3A2E28] dark:text-[#F3E9DC]'
                          : 'border-[#DFD2C1] text-[#8A7A6B] dark:border-[#42352F] dark:text-[#8A7A6B]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="max-h-[22rem] overflow-y-auto">
            {loading && items.length === 0 && (
              <p className="px-3 py-6 text-center text-xs text-[#8A7A6B] dark:text-[#A8998B]">
                Loading…
              </p>
            )}
            {!loading && items.length === 0 && (
              <p className="px-3 py-6 text-center text-xs text-[#8A7A6B] dark:text-[#A8998B]">
                No notifications yet. Payment, membership and security updates appear here.
              </p>
            )}
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleItemClick(item)}
                className={`flex w-full flex-col gap-1 border-b border-[#EFE6DA] px-3 py-2.5 text-left transition last:border-b-0 hover:bg-[#FBF6EF] dark:border-[#332A28] dark:hover:bg-[#2A2222] ${
                  item.read ? '' : 'bg-[#FDF8F0] dark:bg-[#251F1E]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${CATEGORY_TONE[item.category]}`}
                  >
                    {item.category}
                  </span>
                  <span className="ml-auto text-[10px] text-[#8A7A6B] dark:text-[#A8998B]">
                    {relativeTime(item.createdAt)}
                  </span>
                </span>
                <span className="text-xs font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                  {item.title}
                </span>
                <span className="text-[11px] leading-relaxed text-[#5C4E44] dark:text-[#C6B8AA]">
                  {item.body}
                </span>
              </button>
            ))}
          </div>

          {error && (
            <p className="border-t border-[#DFD2C1] px-3 py-2 text-[11px] text-[#9B2C2C] dark:border-[#42352F] dark:text-[#F3B4B4]">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
