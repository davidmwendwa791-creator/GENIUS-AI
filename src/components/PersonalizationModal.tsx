import {
  Accessibility,
  Brain,
  Check,
  Globe,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import type {
  FontScale,
  ModelChoice,
  PersonalizationConfig,
  PreferredCurrency,
  ThemeMode,
  UserProfile,
} from '../types/genius.ts';

interface ModelOption {
  id: ModelChoice;
  label: string;
  description: string;
}

const DEFAULT_MODELS: ModelOption[] = [
  {
    id: 'auto',
    label: 'Auto (Recommended)',
    description:
      'Selects Gemini 4 Hydrogen for deep reasoning and search, with automatic resilient fallback to Gemini 3.5 Flash Lite.',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    description:
      'Primary flagship model with high-depth reasoning and Google Search grounding in Research mode.',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    description:
      'Fast, lightweight, high-availability model ideal for rapid ideation, drafting, and instant answers.',
  },
];

interface PersonalizationModalProps {
  open: boolean;
  onClose: () => void;
  config: PersonalizationConfig;
  theme: ThemeMode;
  onThemeChange: (next: ThemeMode) => void;
  user: UserProfile | null;
  onSave: (next: PersonalizationConfig, updatedUser?: UserProfile) => void;
  onOpenAccount: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function PersonalizationModal({
  open,
  onClose,
  config,
  theme,
  onThemeChange,
  user,
  onSave,
  onOpenAccount,
  onNotify,
}: PersonalizationModalProps) {
  const [draft, setDraft] = useState<PersonalizationConfig>({
    ...config,
    memoryEnabled: config.memoryEnabled !== false,
  });
  const [models, setModels] = useState<ModelOption[]>(DEFAULT_MODELS);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft({
      ...config,
      memoryEnabled: config.memoryEnabled !== false,
      fontSize: config.fontSize || 'medium',
      reducedMotion: Boolean(config.reducedMotion),
      highContrast: Boolean(config.highContrast),
      preferredCurrency: config.preferredCurrency || 'KES',
      timeZone: config.timeZone || 'Africa/Nairobi',
      aiTrainingOptOut: Boolean(config.aiTrainingOptOut),
      analyticsConsent: config.analyticsConsent !== false,
    });
    apiFetch<{ models?: ModelOption[] }>('/api/gemini/models')
      .then((res) => {
        if (Array.isArray(res.models) && res.models.length > 0) {
          setModels(res.models);
        }
      })
      .catch(() => undefined);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, config, onClose]);

  if (!open) return null;

  const handleSave = async () => {
    const cleaned: PersonalizationConfig = {
      preferredModel: draft.preferredModel,
      responseStyle: draft.responseStyle,
      expertiseLevel: draft.expertiseLevel,
      customInstructions: draft.customInstructions.trim().slice(0, 600),
      memoryEnabled: draft.memoryEnabled !== false,
      fontSize: draft.fontSize || 'medium',
      reducedMotion: Boolean(draft.reducedMotion),
      highContrast: Boolean(draft.highContrast),
      preferredCurrency: draft.preferredCurrency || 'KES',
      timeZone: draft.timeZone || 'Africa/Nairobi',
      aiTrainingOptOut: Boolean(draft.aiTrainingOptOut),
      analyticsConsent: draft.analyticsConsent !== false,
    };

    if (!user) {
      onSave(cleaned);
      onNotify('Intelligence, accessibility & regional preferences saved.');
      onClose();
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ personalization: cleaned }),
      });
      onSave(res.user.personalization || cleaned, res.user);
      onNotify('Personalization synced to your GENIUS AI account.');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save preferences.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const memoryActive = draft.memoryEnabled !== false;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Intelligence, Memory and Global Personalization"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#211B1B]/75 p-4 backdrop-blur-sm"
    >
      <div className="surface-porcelain max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl p-6 sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b border-[#DFD2C1] pb-4 dark:border-[#42352F]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#D8B77C]/35 bg-[#F3E9DC] text-[#805D68] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#E8CEA0]">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                Intelligence, Memory &amp; Appearance
              </h2>
              <p className="text-xs text-[#42352F] dark:text-[#D9CCBE]">
                Configure theme, Gemini model routing, memory context, and response depth
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-xl p-2 text-[#42352F] transition hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#211B1B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-6">
          {/* Official Luxury Theme Mode */}
          <div>
            <label className="mb-2 block text-xs font-semibold tracking-wide text-[#846128] uppercase dark:text-[#E8CEA0]">
              Luxury Appearance
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onThemeChange('dark')}
                className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition ${
                  theme === 'dark'
                    ? 'border-[#D8B77C] bg-[#211B1B] shadow-xs'
                    : 'border-[#DFD2C1] bg-[#FFFDF9] hover:border-[#D8B77C]/60 dark:border-[#42352F] dark:bg-[#211B1B]/65'
                }`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D8B77C]/45 bg-[#302626] text-[#D8B77C]">
                  <Moon className="h-4 w-4" />
                </span>
                <span>
                  <span
                    className={`block text-xs font-semibold ${
                      theme === 'dark' ? 'text-[#F3E9DC]' : 'text-[#211B1B] dark:text-[#F3E9DC]'
                    }`}
                  >
                    Midnight Espresso
                  </span>
                  <span
                    className={`block text-[11px] ${
                      theme === 'dark' ? 'text-[#D9CCBE]' : 'text-[#705D54] dark:text-[#A99B8F]'
                    }`}
                  >
                    Espresso &amp; Champagne Gold
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => onThemeChange('light')}
                className={`flex items-center gap-3 rounded-2xl border p-3 text-left transition ${
                  theme === 'light'
                    ? 'border-[#D8B77C] bg-[#FFFDF9] shadow-xs dark:bg-[#211B1B]'
                    : 'border-[#DFD2C1] bg-[#FFFDF9]/80 hover:border-[#D8B77C]/60 dark:border-[#42352F] dark:bg-[#211B1B]/65'
                }`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DFD2C1] bg-[#F3E9DC] text-[#846128]">
                  <Sun className="h-4 w-4" />
                </span>
                <span>
                  <span className="block text-xs font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                    Pearl &amp; Ivory
                  </span>
                  <span className="block text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                    Warm Ivory &amp; Gold
                  </span>
                </span>
              </button>
            </div>
          </div>

          {/* User-Controlled Memory Toggle */}
          <div className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 dark:border-[#42352F] dark:bg-[#211B1B]">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D8B77C]/35 bg-[#F3E9DC] text-[#846128] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#E8CEA0]">
                  <Brain className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                    Personal Context &amp; Conversation Memory
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#42352F] dark:text-[#D9CCBE]">
                    {memoryActive
                      ? 'Enabled — GENIUS AI retains turn history, language preferences, and your custom instructions.'
                      : 'Paused — Each prompt runs cleanly without saved instructions or prior conversation memory.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={memoryActive}
                onClick={() =>
                  setDraft((prev) => ({ ...prev, memoryEnabled: !(prev.memoryEnabled !== false) }))
                }
                className={`relative mt-1 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                  memoryActive
                    ? 'border-[#D8B77C] bg-[#D8B77C]'
                    : 'border-[#DFD2C1] bg-[#E5D7C6] dark:border-[#42352F] dark:bg-[#302626]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition ${
                    memoryActive
                      ? 'translate-x-6 bg-[#211B1B]'
                      : 'translate-x-1 bg-[#FFFDF9] dark:bg-[#A99B8F]'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Model Selection */}
          <div>
            <label className="mb-2 block text-xs font-semibold tracking-wide text-[#846128] uppercase dark:text-[#E8CEA0]">
              Gemini Model Routing
            </label>
            <div className="space-y-2">
              {models.map((m) => {
                const selected = draft.preferredModel === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, preferredModel: m.id }))}
                    className={`flex w-full items-start justify-between gap-3 rounded-2xl border p-3.5 text-left transition ${
                      selected
                        ? 'border-[#D8B77C] bg-[#F3E9DC]/75 dark:bg-[#211B1B]'
                        : 'border-[#DFD2C1] bg-[#FFFDF9] hover:border-[#D8B77C]/60 dark:border-[#42352F] dark:bg-[#211B1B]/60 dark:hover:border-[#D8B77C]/45'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                        {m.label}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-[#42352F] dark:text-[#D9CCBE]">
                        {m.description}
                      </p>
                    </div>
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                        selected
                          ? 'border-[#846128] bg-[#846128] text-[#FFFDF9] dark:border-[#D8B77C] dark:bg-[#D8B77C] dark:text-[#211B1B]'
                          : 'border-[#DFD2C1] bg-[#FFFDF9] dark:border-[#42352F] dark:bg-[#302626]'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Response Style & Knowledge Level */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-xs font-semibold tracking-wide text-[#846128] uppercase dark:text-[#E8CEA0]">
                Response Style
              </label>
              <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#F3E9DC] p-1 dark:bg-[#211B1B]">
                {(
                  [
                    { id: 'balanced', label: 'Balanced' },
                    { id: 'concise', label: 'Concise' },
                    { id: 'detailed', label: 'Detailed' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, responseStyle: item.id }))}
                    className={`rounded-xl py-2 text-xs font-semibold transition ${
                      draft.responseStyle === item.id
                        ? 'bg-[#FFFDF9] text-[#211B1B] shadow-xs dark:bg-[#302626] dark:text-[#E8CEA0]'
                        : 'text-[#42352F] hover:text-[#211B1B] dark:text-[#A99B8F] dark:hover:text-[#F3E9DC]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold tracking-wide text-[#846128] uppercase dark:text-[#E8CEA0]">
                Knowledge Depth
              </label>
              <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#F3E9DC] p-1 dark:bg-[#211B1B]">
                {(
                  [
                    { id: 'adaptive', label: 'Adaptive' },
                    { id: 'beginner', label: 'Simple' },
                    { id: 'expert', label: 'Expert' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, expertiseLevel: item.id }))}
                    className={`rounded-xl py-2 text-xs font-semibold transition ${
                      draft.expertiseLevel === item.id
                        ? 'bg-[#FFFDF9] text-[#211B1B] shadow-xs dark:bg-[#302626] dark:text-[#E8CEA0]'
                        : 'text-[#42352F] hover:text-[#211B1B] dark:text-[#A99B8F] dark:hover:text-[#F3E9DC]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Custom Instructions */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                htmlFor="custom-instructions-input"
                className="text-xs font-semibold tracking-wide text-[#846128] uppercase dark:text-[#E8CEA0]"
              >
                Custom Context &amp; Instructions
              </label>
              <span className="text-[11px] text-[#705D54] tabular-nums dark:text-[#A99B8F]">
                {draft.customInstructions.length}/600
              </span>
            </div>
            <textarea
              id="custom-instructions-input"
              rows={3}
              maxLength={600}
              spellCheck={true}
              autoCorrect="on"
              autoCapitalize="sentences"
              disabled={!memoryActive}
              value={draft.customInstructions}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, customInstructions: e.target.value }))
              }
              placeholder="e.g., I'm a university economics student in Nairobi. Use practical East African examples and keep math derivations step-by-step."
              className="w-full rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-3 text-sm text-[#211B1B] placeholder:text-[#705D54] focus:border-[#D8B77C] focus:outline-none disabled:opacity-50 dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC] dark:placeholder:text-[#A99B8F]"
            />
          </div>

          {/* Accessibility & Readability */}
          <div className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 dark:border-[#42352F] dark:bg-[#211B1B]">
            <div className="mb-3 flex items-center gap-2">
              <Accessibility className="h-4 w-4 text-[#846128] dark:text-[#E8CEA0]" />
              <p className="text-xs font-semibold tracking-wide text-[#846128] uppercase dark:text-[#E8CEA0]">
                Accessibility &amp; Display Scale
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#42352F] dark:text-[#D9CCBE]">
                  Text Size
                </label>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#F3E9DC] p-1 dark:bg-[#302626]">
                  {(
                    [
                      { id: 'small', label: 'Small' },
                      { id: 'medium', label: 'Std' },
                      { id: 'large', label: 'Large' },
                    ] as Array<{ id: FontScale; label: string }>
                  ).map((sz) => (
                    <button
                      key={sz.id}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, fontSize: sz.id }))}
                      className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                        (draft.fontSize || 'medium') === sz.id
                          ? 'bg-[#FFFDF9] text-[#211B1B] shadow-xs dark:bg-[#211B1B] dark:text-[#E8CEA0]'
                          : 'text-[#42352F] dark:text-[#A99B8F]'
                      }`}
                    >
                      {sz.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[#DFD2C1] px-3 py-2 text-xs dark:border-[#42352F]">
                <span className="font-medium text-[#211B1B] dark:text-[#F3E9DC]">Reduce Motion</span>
                <input
                  type="checkbox"
                  checked={Boolean(draft.reducedMotion)}
                  onChange={(e) => setDraft((p) => ({ ...p, reducedMotion: e.target.checked }))}
                  className="accent-[#D8B77C]"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[#DFD2C1] px-3 py-2 text-xs dark:border-[#42352F]">
                <span className="font-medium text-[#211B1B] dark:text-[#F3E9DC]">High Contrast</span>
                <input
                  type="checkbox"
                  checked={Boolean(draft.highContrast)}
                  onChange={(e) => setDraft((p) => ({ ...p, highContrast: e.target.checked }))}
                  className="accent-[#D8B77C]"
                />
              </label>
            </div>
          </div>

          {/* Global Region & Currency */}
          <div className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 dark:border-[#42352F] dark:bg-[#211B1B]">
            <div className="mb-3 flex items-center gap-2">
              <Globe className="h-4 w-4 text-[#846128] dark:text-[#E8CEA0]" />
              <p className="text-xs font-semibold tracking-wide text-[#846128] uppercase dark:text-[#E8CEA0]">
                Global Region, Currency &amp; Time Zone
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#42352F] dark:text-[#D9CCBE]">
                  Display Currency
                </label>
                <select
                  value={draft.preferredCurrency || 'KES'}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, preferredCurrency: e.target.value as PreferredCurrency }))
                  }
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs font-medium text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                >
                  <option value="KES">KES — Kenyan Shilling (KSh)</option>
                  <option value="USD">USD — US Dollar ($)</option>
                  <option value="EUR">EUR — Euro (€)</option>
                  <option value="GBP">GBP — British Pound (£)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#42352F] dark:text-[#D9CCBE]">
                  Time Zone
                </label>
                <select
                  value={draft.timeZone || 'Africa/Nairobi'}
                  onChange={(e) => setDraft((p) => ({ ...p, timeZone: e.target.value }))}
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs font-medium text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                >
                  <option value="Africa/Nairobi">Africa/Nairobi (EAT +03:00)</option>
                  <option value="Africa/Johannesburg">Africa/Johannesburg (SAST +02:00)</option>
                  <option value="Africa/Lagos">Africa/Lagos (WAT +01:00)</option>
                  <option value="UTC">UTC (Universal Coordinated Time)</option>
                  <option value="Europe/London">Europe/London (GMT/BST)</option>
                  <option value="Europe/Paris">Europe/Paris (CET)</option>
                  <option value="Asia/Dubai">Asia/Dubai (GST +04:00)</option>
                  <option value="Asia/Tokyo">Asia/Tokyo (JST +09:00)</option>
                  <option value="America/New_York">America/New_York (EST/EDT)</option>
                  <option value="America/Los_Angeles">America/Los_Angeles (PST/PDT)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Privacy & Consent Controls */}
          <div className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 dark:border-[#42352F] dark:bg-[#211B1B]">
            <div className="mb-2.5 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#846128] dark:text-[#E8CEA0]" />
              <p className="text-xs font-semibold tracking-wide text-[#846128] uppercase dark:text-[#E8CEA0]">
                Privacy &amp; Data Governance
              </p>
            </div>
            <div className="space-y-2 text-xs">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <span className="text-[#211B1B] dark:text-[#F3E9DC]">
                  Exclude my conversations from optional AI quality sampling
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(draft.aiTrainingOptOut)}
                  onChange={(e) => setDraft((p) => ({ ...p, aiTrainingOptOut: e.target.checked }))}
                  className="accent-[#D8B77C]"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <span className="text-[#211B1B] dark:text-[#F3E9DC]">
                  Allow essential reliability diagnostics
                </span>
                <input
                  type="checkbox"
                  checked={draft.analyticsConsent !== false}
                  onChange={(e) => setDraft((p) => ({ ...p, analyticsConsent: e.target.checked }))}
                  className="accent-[#D8B77C]"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#DFD2C1] pt-4 dark:border-[#42352F]">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAccount();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2 text-xs font-semibold text-[#211B1B] transition hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
          >
            <UserIcon className="h-3.5 w-3.5 text-[#846128] dark:text-[#D8B77C]" />
            <span>{user ? 'Account & Profile' : 'Sign In / Account'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-[#42352F] hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#211B1B]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="btn-obsidian inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#D8B77C] dark:text-[#211B1B]" />
              <span>{saving ? 'Saving...' : 'Apply Settings'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
