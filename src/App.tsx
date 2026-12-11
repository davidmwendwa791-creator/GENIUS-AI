import {
  AudioLines,
  Bookmark,
  CreditCard,
  LayoutGrid,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  Search,
  Settings,
  Shield,
  Sun,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  Component,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { AccountDashboard } from './components/AccountDashboard.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuthAccountModal } from './components/AuthAccountModal.tsx';
import { ChatWorkspace } from './components/ChatWorkspace.tsx';
import { GlobalSearch } from './components/GlobalSearch.tsx';
import { InstallAppButton } from './components/InstallAppButton.tsx';
import { NotificationCenter } from './components/NotificationCenter.tsx';
import { PageStack } from './components/PageStack.tsx';
import { PersonalizationModal } from './components/PersonalizationModal.tsx';
import { SubscriptionsMpesa } from './components/SubscriptionsMpesa.tsx';
import { ToolsStudio } from './components/ToolsStudio.tsx';
import { VoiceAssistantModal } from './components/VoiceAssistantModal.tsx';
import { apiFetch, setAuthToken } from './lib/api.ts';
import type {
  Conversation,
  PersonalizationConfig,
  ThemeMode,
  ToolId,
  UserProfile,
} from './types/genius.ts';

type AppTab = 'chat' | 'tools' | 'plans' | 'dashboard' | 'admin';

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected rendering error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#211B1B] p-6 text-[#F3E9DC]">
          <div className="surface-porcelain max-w-md rounded-3xl p-8 text-center">
            <h1 className="text-xl font-semibold font-display">GENIUS AI Recovered Safely</h1>
            <p className="mt-2 text-xs text-[#D9CCBE]">
              An unexpected display issue occurred ({this.state.message}). Your data remains intact.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-champagne mt-5 rounded-xl px-5 py-2.5 text-xs font-semibold"
            >
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const DEFAULT_PERSONALIZATION: PersonalizationConfig = {
  preferredModel: 'auto',
  responseStyle: 'balanced',
  expertiseLevel: 'adaptive',
  customInstructions: '',
  memoryEnabled: true,
  fontSize: 'medium',
  reducedMotion: false,
  highContrast: false,
  preferredCurrency: 'KES',
  timeZone:
    typeof Intl !== 'undefined'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Nairobi'
      : 'Africa/Nairobi',
  aiTrainingOptOut: false,
  analyticsConsent: true,
};

const PERSONALIZATION_STORAGE_KEY = 'genius_ai_personalization_v1';
const THEME_STORAGE_KEY = 'genius_ai_theme_v2';

function loadLocalTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage error
  }
  return 'dark';
}

function loadLocalPersonalization(): PersonalizationConfig {
  try {
    const raw = localStorage.getItem(PERSONALIZATION_STORAGE_KEY);
    if (!raw) return DEFAULT_PERSONALIZATION;
    const parsed = JSON.parse(raw) as Partial<PersonalizationConfig>;
    return {
      preferredModel: parsed.preferredModel || 'auto',
      responseStyle: parsed.responseStyle || 'balanced',
      expertiseLevel: parsed.expertiseLevel || 'adaptive',
      customInstructions: parsed.customInstructions || '',
      memoryEnabled: parsed.memoryEnabled !== false,
      fontSize: parsed.fontSize || 'medium',
      reducedMotion: Boolean(parsed.reducedMotion),
      highContrast: Boolean(parsed.highContrast),
      preferredCurrency: parsed.preferredCurrency || 'KES',
      timeZone: parsed.timeZone || DEFAULT_PERSONALIZATION.timeZone,
      aiTrainingOptOut: Boolean(parsed.aiTrainingOptOut),
      analyticsConsent: parsed.analyticsConsent !== false,
    };
  } catch {
    return DEFAULT_PERSONALIZATION;
  }
}

function createBlankConversation(): Conversation {
  const now = new Date().toISOString();
  return {
    id: `conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId: 'guest',
    title: 'New Conversation',
    mode: 'general',
    isSaved: false,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

export default function App() {
  const [activeTab, setActiveTabState] = useState<AppTab>('chat');
  // Visited pages stay mounted, so switching never destroys scroll position, drafts or tool state.
  // pageTransition tells the stack whether to slide over (push) or reveal the page beneath (pop).
  const [mountedTabs, setMountedTabs] = useState<AppTab[]>(['chat']);
  const [pageTransition, setPageTransition] = useState<'push' | 'pop' | 'none'>('none');
  const tabHistory = useRef<AppTab[]>([]);
  const drawerTouchStart = useRef<{ x: number; y: number } | null>(null);

  const navigateTab = (next: AppTab) => {
    if (next === activeTab) return;
    tabHistory.current = [...tabHistory.current.filter((t) => t !== activeTab), activeTab].slice(-8);
    setActiveTabState(next);
    setPageTransition('push');
    setMountedTabs((prev) => (prev.includes(next) ? prev : [...prev, next]));
  };

  /** Swipe the top page away to reveal the page it was covering. */
  const revealPreviousPage = () => {
    const history = tabHistory.current;
    const previous = history[history.length - 1];
    if (!previous) return;
    tabHistory.current = history.slice(0, -1);
    setActiveTabState(previous);
    setPageTransition('pop');
    setMountedTabs((prev) => (prev.includes(previous) ? prev : [...prev, previous]));
  };

  // Existing call sites keep calling setActiveTab(...); every switch now slides instead of snapping.
  const setActiveTab = navigateTab;
  const [selectedTool, setSelectedTool] = useState<ToolId | undefined>(undefined);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [conversations, setConversations] = useState<Conversation[]>([
    createBlankConversation(),
  ]);
  const [activeConvId, setActiveConvId] = useState<string>(conversations[0].id);
  const [historySearch, setHistorySearch] = useState('');
  const [savedOnly, setSavedOnly] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => loadLocalTheme());
  const [personalization, setPersonalization] = useState<PersonalizationConfig>(() =>
    loadLocalPersonalization()
  );
  const [announcement, setAnnouncement] = useState('');
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'error' } | null>(null);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ configured: boolean }>('/api/brain/status')
      .then((res) => {
        if (!cancelled) setAiConfigured(Boolean(res.configured));
      })
      .catch(() => {
        if (!cancelled) setAiConfigured(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const notify = (msg: string, tone: 'info' | 'error' = 'info') => {
    setToast({ msg, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 4200);
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage error
    }
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.fontScale = personalization.fontSize || 'medium';
    root.dataset.reducedMotion = personalization.reducedMotion ? 'true' : 'false';
    root.dataset.highContrast = personalization.highContrast ? 'true' : 'false';
  }, [personalization.fontSize, personalization.reducedMotion, personalization.highContrast]);

  useEffect(() => {
    apiFetch<{ settings?: { announcement?: string } }>('/api/health')
      .then((res) => {
        if (res.settings?.announcement) setAnnouncement(res.settings.announcement);
      })
      .catch(() => undefined);
  }, []);

  // Escape always closes the navigation drawer, so it can never trap the page.
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  const loadUserConversations = async (loggedInUser: UserProfile) => {
    try {
      const res = await apiFetch<{ conversations: Conversation[] }>('/api/conversations');
      if (res.conversations.length > 0) {
        setConversations(res.conversations);
        setActiveConvId(res.conversations[0].id);
      } else {
        const fresh = { ...createBlankConversation(), userId: loggedInUser.id };
        setConversations([fresh]);
        setActiveConvId(fresh.id);
      }
    } catch {
      // Keep current session
    }
  };

  const handleAuthenticated = (loggedInUser: UserProfile) => {
    setUser(loggedInUser);
    if (loggedInUser.personalization) {
      const merged: PersonalizationConfig = {
        ...DEFAULT_PERSONALIZATION,
        ...loggedInUser.personalization,
        memoryEnabled: loggedInUser.personalization.memoryEnabled !== false,
      };
      setPersonalization(merged);
      try {
        localStorage.setItem(PERSONALIZATION_STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // Ignore storage error
      }
    }
    loadUserConversations(loggedInUser);
  };

  const handleSignOut = () => {
    setAuthToken(null);
    setUser(null);
    const fresh = createBlankConversation();
    setConversations([fresh]);
    setActiveConvId(fresh.id);
    setActiveTab('chat');
    notify('Signed out cleanly.');
  };

  const activeConversation = useMemo(() => {
    return (
      conversations.find((c) => c.id === activeConvId) ||
      conversations[0] ||
      createBlankConversation()
    );
  }, [conversations, activeConvId]);

  const filteredConversations = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return conversations.filter((c) => {
      if (savedOnly && !c.isSaved) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
      );
    });
  }, [conversations, historySearch, savedOnly]);

  const handleNewChat = () => {
    const fresh: Conversation = {
      ...createBlankConversation(),
      userId: user?.id || 'guest',
    };
    setConversations((prev) => [fresh, ...prev]);
    setActiveConvId(fresh.id);
    setActiveTab('chat');
    setSidebarOpen(false);
  };

  const handleUpdateConversation = (updated: Conversation) => {
    setConversations((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((c) => (c.id === updated.id ? updated : c));
    });
  };

  const handleDeleteConversation = async (id: string) => {
    const remaining = conversations.filter((c) => c.id !== id);
    if (remaining.length === 0) {
      const fresh = { ...createBlankConversation(), userId: user?.id || 'guest' };
      setConversations([fresh]);
      setActiveConvId(fresh.id);
    } else {
      setConversations(remaining);
      if (activeConvId === id) {
        setActiveConvId(remaining[0].id);
      }
    }
    if (user) {
      await apiFetch(`/api/conversations/${id}`, { method: 'DELETE' }).catch(() => undefined);
    }
    notify('Conversation deleted.');
  };

  const handleContinueToolInChat = (prompt: string, output: string) => {
    const now = new Date().toISOString();
    const conv: Conversation = {
      id: `conv_${Date.now()}`,
      userId: user?.id || 'guest',
      title: prompt.slice(0, 48) + (prompt.length > 48 ? '...' : ''),
      mode: 'general',
      isSaved: false,
      messages: [
        {
          id: `msg_${Date.now()}_u`,
          role: 'user',
          content: prompt,
          createdAt: now,
        },
        {
          id: `msg_${Date.now()}_a`,
          role: 'assistant',
          content: output,
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    setConversations((prev) => [conv, ...prev]);
    setActiveConvId(conv.id);
    setActiveTab('chat');
    if (user) {
      apiFetch('/api/conversations', { method: 'POST', body: JSON.stringify(conv) }).catch(
        () => undefined
      );
    }
  };

  return (
    <AppErrorBoundary>
    <div className="flex h-[var(--g-app-height,100dvh)] flex-col overflow-hidden bg-[#FFFDF9] text-[#211B1B] dark:bg-[#211B1B] dark:text-[#F3E9DC]">
      <a
        href="#genius-main-viewport"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:rounded-xl focus:bg-[#D8B77C] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[#211B1B]"
      >
        Skip to main content
      </a>
      {/* Top Bar Contract: Zone 1 Brand — Zone 2 Single-line Nav — Zone 3 Primary Action */}
      <header className="relative z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[#DFD2C1] bg-[#FFFDF9]/95 px-4 backdrop-blur-md sm:gap-8 sm:px-6 dark:border-[#42352F] dark:bg-[#211B1B]/95">
        {/* Zone 1: Single-line Brand Title */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="rounded-xl p-2 text-[#42352F] transition hover:bg-[#F3E9DC] lg:hidden dark:text-[#F3E9DC] dark:hover:bg-[#302626]"
            aria-label="Toggle conversations drawer"
          >
            <Menu className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('chat')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <img
              src="/src/assets/images/genius_emblem_pearl_1796889480371.jpg"
              alt="GENIUS AI"
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-xl border border-[#D8B77C]/55 object-cover"
            />
            <span className="text-lg font-semibold tracking-tight text-[#211B1B] font-display whitespace-nowrap shrink-0 dark:text-[#F3E9DC]">
              GENIUS AI
            </span>
          </button>
        </div>

        {/* Zone 2: Concise Single-Line Navigation Links */}
        <nav className="hidden items-center gap-6 text-sm font-medium text-[#42352F] md:flex dark:text-[#D9CCBE]">
          {(
            [
              { id: 'chat', label: 'AI Chat' },
              { id: 'tools', label: 'AI Tools' },
              { id: 'plans', label: 'Subscriptions' },
              { id: 'dashboard', label: 'Account' },
              { id: 'admin', label: 'Admin' },
            ] as Array<{ id: AppTab; label: string }>
          ).map((nav) => {
            const active = activeTab === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => setActiveTab(nav.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'font-semibold text-[#211B1B] underline decoration-[#D8B77C] decoration-2 underline-offset-8 dark:text-[#E8CEA0]'
                    : 'hover:text-[#211B1B] dark:hover:text-[#F3E9DC]'
                }`}
              >
                {nav.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex shrink-0 items-center gap-2">
          <InstallAppButton />
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search workspace"
            className="rounded-xl p-2 text-[#42352F] transition hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#302626]"
          >
            <Search className="h-5 w-5" />
          </button>
          <NotificationCenter
            user={user}
            onNavigate={(href) => {
              if (href === '#payments') setActiveTab('plans');
              else if (href === '#account') setActiveTab('dashboard');
            }}
          />
          {user ? (
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="btn-champagne inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName}
                  className="h-5 w-5 rounded-full border border-[#211B1B]/25 object-cover"
                />
              ) : (
                <UserIcon className="h-3.5 w-3.5" />
              )}
              <span className="max-w-[120px] truncate">{user.fullName}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="btn-obsidian rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      {/* Optional Platform Announcement */}
      {announcement && (
        <div className="border-b border-[#D8B77C]/35 bg-[#F3E9DC] px-4 py-1.5 text-center text-xs text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#E8CEA0]">
          {announcement}
        </div>
      )}

      {/* Global search across the signed-in user's own workspace */}
      <GlobalSearch
        user={user}
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onOpenConversation={(id) => {
          setActiveConvId(id);
          setActiveTab('chat');
        }}
        onOpenWorkspace={() => setActiveTab('dashboard')}
      />

      {/* Main Content Layout */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* Mobile/Tablet Navigation & History Drawer */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-40 bg-[#211B1B]/60 backdrop-blur-xs lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        <aside
          onTouchStart={(event: ReactTouchEvent<HTMLElement>) => {
            const touch = event.touches[0];
            if (touch) drawerTouchStart.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={(event: ReactTouchEvent<HTMLElement>) => {
            const start = drawerTouchStart.current;
            drawerTouchStart.current = null;
            const touch = event.changedTouches[0];
            if (!start || !touch) return;
            const dx = touch.clientX - start.x;
            const dy = touch.clientY - start.y;
            // Swipe the drawer back to the left to close it.
            if (dx < -70 && Math.abs(dy) < 60) setSidebarOpen(false);
          }}
          className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-[#DFD2C1] bg-[#F3E9DC] shadow-[0_26px_64px_-32px_rgba(33,27,27,0.5)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:static lg:translate-x-0 lg:shadow-none dark:border-[#42352F] dark:bg-[#302626] ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          } ${activeTab !== 'chat' ? 'lg:hidden' : ''}`}
        >
          <div className="flex items-center justify-between border-b border-[#DFD2C1] px-4 py-3 lg:hidden dark:border-[#42352F]">
            <span className="text-sm font-semibold font-display text-[#211B1B] dark:text-[#F3E9DC]">
              GENIUS AI
            </span>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="rounded-lg p-1.5 text-[#42352F] dark:text-[#F3E9DC]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Mobile Quick Nav Links */}
          <div className="grid grid-cols-2 gap-1.5 border-b border-[#DFD2C1] p-3 md:hidden dark:border-[#42352F]">
            {[
              { id: 'chat' as AppTab, label: 'AI Chat', icon: MessageSquare },
              { id: 'tools' as AppTab, label: 'AI Tools', icon: LayoutGrid },
              { id: 'plans' as AppTab, label: 'Plans', icon: CreditCard },
              { id: 'dashboard' as AppTab, label: 'Account', icon: UserIcon },
              { id: 'admin' as AppTab, label: 'Admin', icon: Shield },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    activeTab === item.id
                      ? 'bg-[#211B1B] text-[#F3E9DC] dark:bg-[#D8B77C] dark:text-[#211B1B]'
                      : 'bg-[#FFFDF9] text-[#42352F] dark:bg-[#211B1B] dark:text-[#D9CCBE]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-2.5 p-3">
            <button
              type="button"
              onClick={handleNewChat}
              className="btn-champagne flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold"
            >
              <Plus className="h-4 w-4" />
              <span>New Conversation</span>
            </button>

            <div className="relative">
              <Search className="absolute top-2.5 left-3 h-3.5 w-3.5 text-[#705D54] dark:text-[#A99B8F]" />
              <input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search history..."
                className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] py-2 pr-3 pl-8 text-xs text-[#211B1B] placeholder:text-[#705D54] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC] dark:placeholder:text-[#A99B8F]"
              />
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-[#E5D7C6]/80 p-1 dark:bg-[#211B1B]">
              <button
                type="button"
                onClick={() => setSavedOnly(false)}
                className={`flex-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                  !savedOnly
                    ? 'bg-[#FFFDF9] text-[#211B1B] shadow-xs dark:bg-[#302626] dark:text-[#F3E9DC]'
                    : 'text-[#42352F] dark:text-[#A99B8F]'
                }`}
              >
                All Chats
              </button>
              <button
                type="button"
                onClick={() => setSavedOnly(true)}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition ${
                  savedOnly
                    ? 'bg-[#FFFDF9] text-[#846128] shadow-xs dark:bg-[#302626] dark:text-[#E8CEA0]'
                    : 'text-[#42352F] dark:text-[#A99B8F]'
                }`}
              >
                <Bookmark className="h-3 w-3" />
                <span>Saved</span>
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto px-2.5 pb-4">
            {filteredConversations.map((c) => {
              const active = c.id === activeConversation.id && activeTab === 'chat';
              return (
                <div
                  key={c.id}
                  className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs transition ${
                    active
                      ? 'border border-[#D8B77C]/65 bg-[#FFFDF9] font-semibold text-[#211B1B] shadow-xs dark:border-[#D8B77C]/45 dark:bg-[#211B1B] dark:text-[#F3E9DC]'
                      : 'text-[#42352F] hover:bg-[#FFFDF9]/75 dark:text-[#D9CCBE] dark:hover:bg-[#211B1B]/65'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveConvId(c.id);
                      setActiveTab('chat');
                      setSidebarOpen(false);
                    }}
                    className="min-w-0 flex-1 truncate text-left"
                  >
                    {c.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteConversation(c.id)}
                    aria-label="Delete conversation"
                    className="shrink-0 rounded-md p-1 text-[#705D54] opacity-75 transition hover:bg-[#805D68]/15 hover:text-[#805D68] lg:opacity-0 lg:group-hover:opacity-100 lg:focus-visible:opacity-100 dark:text-[#A99B8F] dark:hover:bg-[#805D68]/25 dark:hover:text-[#F3E9DC]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
            {filteredConversations.length === 0 && (
              <p className="px-3 py-4 text-center text-xs text-[#705D54] dark:text-[#A99B8F]">
                {historySearch.trim() || savedOnly
                  ? 'No matching conversations found.'
                  : 'Every great conversation begins with one question.'}
              </p>
            )}
          </div>

          <div className="space-y-2 border-t border-[#DFD2C1] p-3 dark:border-[#42352F]">
            <button
              type="button"
              onClick={() => {
                setVoiceOpen(true);
                setSidebarOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-xl border border-[#D8B77C]/45 bg-[#FFFDF9] px-3 py-2.5 text-xs font-semibold text-[#211B1B] transition hover:border-[#D8B77C] hover:bg-[#F3E9DC]/65 dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC] dark:hover:border-[#D8B77C]/60"
            >
              <span>Voice Assistant</span>
              <AudioLines className="h-4 w-4 text-[#805D68] dark:text-[#D8B77C]" />
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('tools');
                setSidebarOpen(false);
              }}
              className="flex w-full items-center justify-between rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2.5 text-xs font-semibold text-[#211B1B] transition hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC] dark:hover:border-[#D8B77C]/50"
            >
              <span>Explore AI Tools</span>
              <LayoutGrid className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(true);
                  setSidebarOpen(false);
                }}
                className="flex flex-1 items-center justify-between rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2.5 text-xs font-semibold text-[#42352F] transition hover:border-[#D8B77C] hover:text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#D9CCBE] dark:hover:border-[#D8B77C]/50 dark:hover:text-[#F3E9DC]"
              >
                <span>Settings</span>
                <Settings className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
              </button>

              <button
                type="button"
                onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
                title={
                  theme === 'light'
                    ? 'Switch to Midnight Espresso theme'
                    : 'Switch to Pearl & Ivory light theme'
                }
                aria-label="Toggle color theme"
                className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] text-[#846128] transition hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#D8B77C] dark:hover:border-[#D8B77C]/55"
              >
                {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </aside>

        {/* Active Workspace Viewport — visited pages stay mounted and slide over one another */}
        <main
          id="genius-main-viewport"
          tabIndex={-1}
          className="relative flex-1 overflow-hidden focus:outline-none"
        >
          <PageStack
            activeId={activeTab}
            transition={pageTransition}
            onSwipeBack={tabHistory.current.length > 0 ? revealPreviousPage : undefined}
            panels={[
              {
                id: 'chat',
                label: 'AI Chat',
                node: mountedTabs.includes('chat') ? (
                  <ChatWorkspace
                    conversation={activeConversation}
                    user={user}
                    aiConfigured={aiConfigured}
                    personalization={personalization}
                    onUpdateConversation={handleUpdateConversation}
                    onDeleteConversation={handleDeleteConversation}
                    onNewChat={handleNewChat}
                    onOpenTool={(toolId) => {
                      setSelectedTool(toolId);
                      setActiveTab('tools');
                    }}
                    onOpenVoiceAssistant={() => setVoiceOpen(true)}
                    onOpenSettings={() => setSettingsOpen(true)}
                    onNotify={notify}
                  />
                ) : null,
              },
              {
                id: 'tools',
                label: 'AI Tools',
                node: mountedTabs.includes('tools') ? (
                  <ToolsStudio
                    initialTool={selectedTool}
                    user={user}
                    onContinueInChat={handleContinueToolInChat}
                    onOpenVoiceAssistant={() => setVoiceOpen(true)}
                    onNotify={notify}
                  />
                ) : null,
              },
              {
                id: 'plans',
                label: 'Subscriptions',
                node: mountedTabs.includes('plans') ? (
                  <SubscriptionsMpesa
                    user={user}
                    preferredCurrency={personalization.preferredCurrency || 'KES'}
                    onOpenAuth={() => setAuthModalOpen(true)}
                    onNotify={notify}
                  />
                ) : null,
              },
              {
                id: 'dashboard',
                label: 'Account',
                node: mountedTabs.includes('dashboard') ? (
                  <AccountDashboard
                    user={user}
                    conversations={conversations}
                    onOpenAuth={() => setAuthModalOpen(true)}
                    onUserUpdated={setUser}
                    onSignOut={handleSignOut}
                    onAccountDeleted={() => {
                      setAuthToken(null);
                      setUser(null);
                      const fresh = createBlankConversation();
                      setConversations([fresh]);
                      setActiveConvId(fresh.id);
                      setActiveTab('chat');
                      notify('Account and workspace data permanently deleted.');
                    }}
                    onSelectConversation={(id) => {
                      setActiveConvId(id);
                      setActiveTab('chat');
                    }}
                    onNavigateTab={(tab) => setActiveTab(tab)}
                    onNotify={notify}
                  />
                ) : null,
              },
              {
                id: 'admin',
                label: 'Admin',
                node: mountedTabs.includes('admin') ? (
                  <AdminDashboard
                    user={user}
                    onOpenAuth={() => setAuthModalOpen(true)}
                    onUserUpdated={setUser}
                    onNotify={notify}
                  />
                ) : null,
              },
            ]}
          />
        </main>
      </div>

      {/* Auth Modal */}
      <AuthAccountModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
        onNotify={notify}
      />

      {/* Two-Way Voice Assistant Modal */}
      <VoiceAssistantModal
        open={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        conversation={activeConversation}
        personalization={personalization}
        isSignedIn={Boolean(user)}
        onUpdateConversation={handleUpdateConversation}
        onNotify={notify}
      />

      {/* Personalization & Settings Modal */}
      <PersonalizationModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        config={personalization}
        theme={theme}
        onThemeChange={setTheme}
        user={user}
        onSave={(next, updatedUser) => {
          setPersonalization(next);
          if (updatedUser) setUser(updatedUser);
          try {
            localStorage.setItem(PERSONALIZATION_STORAGE_KEY, JSON.stringify(next));
          } catch {
            // Ignore storage error
          }
        }}
        onOpenAccount={() => {
          if (user) {
            setActiveTab('dashboard');
          } else {
            setAuthModalOpen(true);
          }
        }}
        onNotify={notify}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-4 bottom-4 z-50 max-w-sm rounded-2xl border px-4 py-3 text-xs font-medium shadow-lg backdrop-blur-md ${
            toast.tone === 'error'
              ? 'surface-blush'
              : 'border-[#D8B77C]/45 bg-[#FFFDF9]/95 text-[#211B1B] dark:border-[#D8B77C]/35 dark:bg-[#302626]/95 dark:text-[#F3E9DC]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
    </AppErrorBoundary>
  );
}
