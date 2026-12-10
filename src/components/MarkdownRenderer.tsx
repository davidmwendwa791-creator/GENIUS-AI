import { Check, Copy } from 'lucide-react';
import { isValidElement, useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

/**
 * Safely closes an odd trailing ``` fence (for live streaming or interrupted code blocks)
 * and normalizes \( ... \) and \[ ... \] delimiters into $ ... $ and $$ ... $$
 * outside fenced/inline code spans so KaTeX renders consistently.
 */
function normalizeMathDelimiters(markdown: string): string {
  const fenceMatches = markdown.match(/^[ \t]*```/gm);
  const safeMarkdown =
    fenceMatches && fenceMatches.length % 2 === 1 ? `${markdown}\n\`\`\`` : markdown;

  const segments = safeMarkdown.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      return segment
        .replace(/\\\[([\s\S]*?)\\\]/g, (_match, expr: string) => `\n$$\n${expr.trim()}\n$$\n`)
        .replace(/\\\((.+?)\\\)/g, (_match, expr: string) => `$${expr.trim()}$`);
    })
    .join('');
}

function extractText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function CodeBlock({ className, children }: { className?: string; children?: ReactNode }) {
  const [copied, setCopied] = useState(false);
  const rawText = useMemo(() => extractText(children).replace(/\n$/, ''), [children]);
  const langMatch = className?.match(/language-([^\s]+)/);
  const lang = langMatch?.[1] || 'code';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="my-4 overflow-hidden rounded-2xl border border-[#42352F] bg-[#191414] text-[#F3E9DC]">
      <div className="flex select-none items-center justify-between border-b border-[#42352F] bg-[#211B1B] px-4 py-2 text-xs text-[#E8CEA0]">
        <span className="font-mono tracking-wide">{lang}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-[#E8CEA0] transition hover:bg-[#302626] hover:text-[#F3E9DC]"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-[#D8B77C]" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-[13px] leading-relaxed font-mono">
        <code className={className ? `${className} hljs` : 'hljs'}>{children}</code>
      </pre>
    </div>
  );
}

export function MarkdownRenderer({ content }: { content: string }) {
  const normalized = useMemo(() => normalizeMathDelimiters(content), [content]);

  return (
    <div className="min-w-0 max-w-none break-words text-[15.5px] leading-[1.72] text-[#211B1B] sm:text-[16px] dark:text-[#F3E9DC]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, [rehypeHighlight, { detect: true, ignoreMissing: true }]]}
        components={{
          h1: ({ children }) => (
            <h1 className="mt-6 mb-2.5 text-xl font-semibold tracking-tight text-[#211B1B] first:mt-0 sm:text-2xl font-display dark:text-[#F3E9DC]">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-5 mb-2 text-lg font-semibold tracking-tight text-[#211B1B] first:mt-0 sm:text-xl font-display dark:text-[#F3E9DC]">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-4 mb-1.5 text-[16px] font-semibold text-[#211B1B] first:mt-0 dark:text-[#E8CEA0]">
              {children}
            </h3>
          ),
          h4: ({ children }) => (
            <h4 className="mt-3.5 mb-1 text-sm font-semibold text-[#846128] first:mt-0 dark:text-[#D8B77C]">
              {children}
            </h4>
          ),
          p: ({ children }) => (
            <p className="mb-3.5 last:mb-0 text-left text-[#211B1B] dark:text-[#F3E9DC]">
              {children}
            </p>
          ),
          strong: ({ children }) => (
            <strong className="font-semibold text-[#211B1B] dark:text-[#FFFDF9]">
              {children}
            </strong>
          ),
          ul: ({ children }) => (
            <ul className="mb-4 list-disc space-y-1.5 pl-6 marker:text-[#846128] dark:marker:text-[#D8B77C]">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-4 list-decimal space-y-1.5 pl-6 marker:font-semibold marker:text-[#846128] dark:marker:text-[#D8B77C]">
              {children}
            </ol>
          ),
          li: ({ children }) => (
            <li className="pl-0.5 text-left text-[#211B1B] dark:text-[#F3E9DC]">{children}</li>
          ),
          hr: () => (
            <hr className="my-5 border-t border-[#DFD2C1] dark:border-[#42352F]" />
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-4 rounded-2xl border border-[#DFD2C1] bg-[#F3E9DC]/65 px-4 py-3 text-[14.5px] leading-relaxed text-[#42352F] dark:border-[#42352F] dark:bg-[#302626]/75 dark:text-[#F3E9DC]">
              {children}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="my-4 overflow-x-auto rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] dark:border-[#42352F] dark:bg-[#211B1B]">
              <table className="w-full min-w-[420px] border-collapse text-left text-[13.5px] tabular-nums">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="border-b border-[#DFD2C1] bg-[#F3E9DC] text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#E8CEA0]">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">{children}</th>
          ),
          td: ({ children }) => (
            <td className="border-t border-[#DFD2C1] px-3.5 py-2.5 align-top text-[#211B1B] dark:border-[#42352F] dark:text-[#F3E9DC]">
              {children}
            </td>
          ),
          a: ({ href, children }) => {
            const safeHref =
              href && (href.startsWith('https://') || href.startsWith('http://')) ? href : undefined;
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-[#846128] underline decoration-[#D8B77C]/70 underline-offset-3 hover:text-[#211B1B] dark:text-[#E8CEA0] dark:hover:text-[#FFFDF9]"
              >
                {children}
              </a>
            );
          },
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const hasHighlight = Boolean(className?.includes('hljs') || className?.includes('language-'));
            const isBlock = hasHighlight || extractText(children).includes('\n');
            if (!isBlock) {
              return (
                <code className="rounded-md bg-[#F3E9DC] px-1.5 py-0.5 text-[13.5px] font-mono text-[#805D68] dark:bg-[#302626] dark:text-[#E8CEA0]">
                  {children}
                </code>
              );
            }
            return <CodeBlock className={className}>{children}</CodeBlock>;
          },
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
