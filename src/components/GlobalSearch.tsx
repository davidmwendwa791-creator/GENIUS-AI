import { useCallback, useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { UserProfile } from '../types/genius.ts';

export interface SearchResult {
  type: 'conversation' | 'file' | 'note' | 'project';
  id: string;
  title: string;
  snippet: string;
  updatedAt: string;
}

interface GlobalSearchProps {
  user: UserProfile | null;
  open: boolean;
  onClose: () => void;
  onOpenConversation: (id: string) => void;
  onOpenWorkspace: () => void;
}

const TYPE_LABEL: Record<SearchResult['type'], string> = {
  conversation: 'Conversation',
  file: 'File',
  note: 'Note',
  project: 'Project',
};

/**
 * Search across the signed-in user's own conversations, files, notes and
 * projects. Results come from the server, scoped to that account.
 */
export function GlobalSearch({
  user,
  open,
  onClose,
  onOpenConversation,
  onOpenWorkspace,
}: GlobalSearchProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searched, setSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setResults([]);
      setError(null);
      setSearched(false);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const runSearch = useCallback(
    async (term: string) => {
      const trimmed = term.trim();
      if (!user || trimmed.length < 2) {
        setResults([]);
        setSearched(false);
        return;
      }
      setLoading(true);
      try {
        const data = await apiFetch<{ results: SearchResult[] }>(
          `/api/search?q=${encodeURIComponent(trimmed)}`
        );
        setResults(data.results || []);
        setSearched(true);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Search failed.');
      } finally {
        setLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (!open) return;
    const handle = window.setTimeout(() => void runSearch(query), 250);
    return () => window.clearTimeout(handle);
  }, [query, open, runSearch]);

  if (!open) return null;

  const select = (result: SearchResult) => {
    if (result.type === 'conversation') onOpenConversation(result.id);
    else onOpenWorkspace();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-[#211B1B]/50 px-4 pt-[10vh] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Search GENIUS AI"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] shadow-2xl dark:border-[#42352F] dark:bg-[#211B1B]">
        <div className="flex items-center gap-2 border-b border-[#DFD2C1] px-3 py-2.5 dark:border-[#42352F]">
          <Search className="h-4 w-4 shrink-0 text-[#8A7A6B] dark:text-[#A8998B]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search conversations, files, notes and projects…"
            aria-label="Search conversations, files, notes and projects"
            className="min-w-0 flex-1 bg-transparent text-sm text-[#211B1B] outline-none placeholder:text-[#A8998B] dark:text-[#F3E9DC]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="rounded-lg p-1.5 text-[#6B5B4E] transition hover:bg-[#F3E9DC] dark:text-[#B9A99B] dark:hover:bg-[#302626]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[50vh] overflow-y-auto">
          {loading && (
            <p className="px-4 py-6 text-center text-xs text-[#8A7A6B] dark:text-[#A8998B]">
              Searching…
            </p>
          )}
          {!loading && !searched && (
            <p className="px-4 py-6 text-center text-xs text-[#8A7A6B] dark:text-[#A8998B]">
              Type at least two characters to search your workspace.
            </p>
          )}
          {!loading && searched && results.length === 0 && (
            <p className="px-4 py-6 text-center text-xs text-[#8A7A6B] dark:text-[#A8998B]">
              No matches for “{query.trim()}”.
            </p>
          )}
          {results.map((result) => (
            <button
              key={`${result.type}-${result.id}`}
              type="button"
              onClick={() => select(result)}
              className="flex w-full flex-col gap-0.5 border-b border-[#EFE6DA] px-4 py-2.5 text-left transition last:border-b-0 hover:bg-[#FBF6EF] dark:border-[#332A28] dark:hover:bg-[#2A2222]"
            >
              <span className="flex items-center gap-2">
                <span className="rounded-full bg-[#F3E9DC] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#8A6B2F] dark:bg-[#3A2E28] dark:text-[#E8CEA0]">
                  {TYPE_LABEL[result.type]}
                </span>
                <span className="truncate text-xs font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                  {result.title}
                </span>
              </span>
              <span className="line-clamp-2 text-[11px] leading-relaxed text-[#5C4E44] dark:text-[#C6B8AA]">
                {result.snippet}
              </span>
            </button>
          ))}
        </div>

        {error && (
          <p className="border-t border-[#DFD2C1] px-4 py-2 text-[11px] text-[#9B2C2C] dark:border-[#42352F] dark:text-[#F3B4B4]">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
