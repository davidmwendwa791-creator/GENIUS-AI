import {
  AlertCircle,
  AudioLines,
  Bookmark,
  BookOpen,
  Briefcase,
  Check,
  Code2,
  Compass,
  Copy,
  Download,
  Eraser,
  FileText,
  Flag,
  Globe,
  Languages,
  Lightbulb,
  Loader2,
  Mic,
  MicOff,
  Palette,
  Paperclip,
  PenLine,
  Pencil,
  RefreshCw,
  Send,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  apiFetch,
  fileToBase64,
  formatBytes,
  streamChatRequest,
  StreamInterruptedError,
} from '../lib/api.ts';
import type {
  ChatMessage,
  ChatMode,
  Conversation,
  PendingAttachment,
  PersonalizationConfig,
  ToolId,
  UserProfile,
} from '../types/genius.ts';
import { CameraModal } from './CameraModal.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';
import { PlusMenu } from './PlusMenu.tsx';

interface ChatWorkspaceProps {
  conversation: Conversation;
  user: UserProfile | null;
  /** null = unknown/checking, false = no model provider configured */
  aiConfigured?: boolean | null;
  personalization: PersonalizationConfig;
  onUpdateConversation: (conv: Conversation) => void;
  onDeleteConversation: (id: string) => void;
  onNewChat: () => void;
  onOpenTool: (toolId?: ToolId) => void;
  onOpenVoiceAssistant: () => void;
  onOpenSettings: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

const CHAT_MODES: Array<{ id: ChatMode; label: string; icon: typeof Sparkles }> = [
  { id: 'general', label: 'Assistant', icon: Sparkles },
  { id: 'research', label: 'Research', icon: Globe },
  { id: 'writing', label: 'Writing', icon: PenLine },
  { id: 'coding', label: 'Coding', icon: Code2 },
  { id: 'education', label: 'Math & Study', icon: BookOpen },
  { id: 'translation', label: 'Translate', icon: Languages },
  { id: 'business', label: 'Business', icon: Briefcase },
];

interface SuggestedPrompt {
  label: string;
  subtitle: string;
  icon: typeof Lightbulb;
  mode: ChatMode;
  prompt: string;
}

const SUGGESTED_PROMPTS: SuggestedPrompt[] = [
  {
    label: 'Explain a complex topic.',
    subtitle: 'Clear intuition & step-by-step clarity',
    icon: Lightbulb,
    mode: 'general',
    prompt:
      'Explain how modern payment networks clear and verify transactions securely in seconds using a clear everyday analogy.',
  },
  {
    label: 'Discover something new.',
    subtitle: 'Breakthroughs across science & tech',
    icon: Compass,
    mode: 'education',
    prompt:
      'Share three fascinating breakthroughs in science, architecture, or computing happening today and why they matter.',
  },
  {
    label: 'Help me write clearly.',
    subtitle: 'Letters, essays & polished prose',
    icon: PenLine,
    mode: 'writing',
    prompt:
      'Help me write a thoughtful, concise opening keynote introducing a new creative technology project.',
  },
  {
    label: 'Research a topic deeply.',
    subtitle: 'Balanced synthesis with web sources',
    icon: Globe,
    mode: 'research',
    prompt:
      'Research the latest clean-energy and battery storage developments shaping East Africa and global markets.',
  },
  {
    label: 'Build a business plan.',
    subtitle: 'Strategy, pricing & launch milestones',
    icon: Briefcase,
    mode: 'business',
    prompt:
      'Outline a practical 90-day business launch plan, pricing tiers, and customer growth strategy from scratch.',
  },
  {
    label: 'Turn ideas into action.',
    subtitle: 'Concrete roadmap from concept to launch',
    icon: Palette,
    mode: 'general',
    prompt:
      'Help me turn an early concept into a concrete, step-by-step action plan with milestones and creative options.',
  },
];

function formatModelLabel(model?: string): string {
  if (!model) return '';
  if (model === 'gemini-4-hydrogen') return 'Gemini 4 Hydrogen';
  if (model === 'gemini-3.5-flash-lite') return 'Gemini 3.5 Flash Lite';
  return model;
}

export function ChatWorkspace({
  conversation,
  user,
  aiConfigured = null,
  personalization,
  onUpdateConversation,
  onDeleteConversation,
  onNewChat,
  onOpenTool,
  onOpenVoiceAssistant,
  onOpenSettings,
  onNotify,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [plusOpen, setPlusOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(conversation.title);
  const [confirmClear, setConfirmClear] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [errorMsgIds, setErrorMsgIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [reportingMsg, setReportingMsg] = useState<ChatMessage | null>(null);
  const [reportReason, setReportReason] = useState<'inaccurate' | 'harmful' | 'privacy' | 'bias' | 'other'>('inaccurate');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const formatTimestamp = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        ...(personalization.timeZone ? { timeZone: personalization.timeZone } : {}),
      });
    } catch {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
  };

  const activeConvIdRef = useRef(conversation.id);
  const sendingLockRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (activeConvIdRef.current !== conversation.id && abortRef.current) {
      abortRef.current.abort();
    }
    activeConvIdRef.current = conversation.id;
    setDraftTitle(conversation.title);
    setConfirmClear(false);
    setEditingMsgId(null);
  }, [conversation.id, conversation.title]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Auto-resize multiline composer smoothly up to 180px without disturbing cursor
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 44), 180);
    el.style.height = `${nextHeight}px`;
  }, [input]);

  // Smooth auto-scroll only when near bottom or when streaming
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceFromBottom < 240 || streaming) {
      bottomRef.current?.scrollIntoView({ behavior: streaming ? 'auto' : 'smooth' });
    }
  }, [conversation.messages, streaming]);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const next: PendingAttachment[] = [];
    for (const file of Array.from(fileList).slice(0, 6)) {
      if (file.size > 12 * 1024 * 1024) {
        onNotify(`${file.name} exceeds the 12 MB attachment limit.`, 'error');
        continue;
      }
      try {
        const base64Data = await fileToBase64(file);
        const mime = file.type || 'text/plain';
        const kind: PendingAttachment['kind'] = mime.startsWith('image/')
          ? 'image'
          : mime === 'application/pdf'
            ? 'pdf'
            : mime.startsWith('audio/')
              ? 'audio'
              : 'document';
        next.push({
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          mimeType: mime,
          sizeBytes: file.size,
          kind,
          base64Data,
          previewUrl: kind === 'image' ? `data:${mime};base64,${base64Data}` : undefined,
        });
      } catch {
        onNotify(`Could not read ${file.name}.`, 'error');
      }
    }
    if (next.length > 0) {
      setAttachments((prev) => [...prev, ...next].slice(0, 6));
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    handleFilesSelected(e.dataTransfer.files);
  };

  const persistConversation = async (conv: Conversation) => {
    if (!user) return;
    await apiFetch('/api/conversations', {
      method: 'POST',
      body: JSON.stringify(conv),
    }).catch(() => undefined);
  };

  const sendMessage = async (
    overridePrompt?: string,
    baseMessages?: ChatMessage[],
    overrideMode?: ChatMode
  ) => {
    if (isOffline) {
      onNotify('You appear to be offline. Reconnect to continue chatting.', 'error');
      return;
    }

    if (sendingLockRef.current || streaming) return;

    const text = (overridePrompt !== undefined ? overridePrompt : input).trim();
    const activeAttachments = overridePrompt !== undefined ? [] : attachments;
    const activeMode = overrideMode || conversation.mode;

    if (!text && activeAttachments.length === 0) return;

    sendingLockRef.current = true;

    const existingMessages = baseMessages || conversation.messages;
    const userMsg: ChatMessage = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      content: text || `Analyze attached file(s): ${activeAttachments.map((a) => a.name).join(', ')}`,
      mode: activeMode,
      attachments: activeAttachments.map(({ base64Data: _b, previewUrl: _p, ...meta }) => meta),
      createdAt: new Date().toISOString(),
    };

    const assistantMsgId = `msg_${Date.now()}_a`;
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      mode: activeMode,
      sources: [],
      feedback: null,
      createdAt: new Date().toISOString(),
    };

    const nextTitle =
      existingMessages.length === 0 && text
        ? text.slice(0, 56) + (text.length > 56 ? '...' : '')
        : conversation.title;

    let workingConv: Conversation = {
      ...conversation,
      title: nextTitle,
      mode: activeMode,
      messages: [...existingMessages, userMsg, assistantMsg],
      updatedAt: new Date().toISOString(),
    };
    setErrorMsgIds((prev) => {
      const next = { ...prev };
      delete next[assistantMsgId];
      return next;
    });
    onUpdateConversation(workingConv);

    if (overridePrompt === undefined) {
      setInput('');
      setAttachments([]);
    }

    setStreaming(true);
    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    });

    const controller = new AbortController();
    abortRef.current = controller;

    const targetConvId = conversation.id;
    let accText = '';
    let resolvedModel = '';
    const accSources: Array<{ title: string; uri: string }> = [];

    try {
      const result = await streamChatRequest(
        {
          conversationId: targetConvId,
          prompt: userMsg.content,
          mode: activeMode,
          history: existingMessages.map((m) => ({ role: m.role, content: m.content })),
          attachments: activeAttachments.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            base64Data: a.base64Data,
          })),
          personalization,
        },
        (chunk) => {
          if (activeConvIdRef.current !== targetConvId) return;
          if (chunk.text) accText += chunk.text;
          if (chunk.model) resolvedModel = chunk.model;
          if (chunk.sources) {
            for (const s of chunk.sources) {
              if (!accSources.some((x) => x.uri === s.uri)) accSources.push(s);
            }
          }
          workingConv = {
            ...workingConv,
            messages: workingConv.messages.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: accText,
                    sources: accSources,
                    modelUsed: resolvedModel || m.modelUsed,
                  }
                : m
            ),
            updatedAt: new Date().toISOString(),
          };
          onUpdateConversation(workingConv);
        },
        controller.signal
      );

      if (activeConvIdRef.current !== targetConvId) return;

      workingConv = {
        ...workingConv,
        messages: workingConv.messages.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: accText,
                finishReason: result.finishReason,
                incompleteReason: result.truncated ? 'truncated' : null,
              }
            : m
        ),
        updatedAt: new Date().toISOString(),
      };
      onUpdateConversation(workingConv);
      if (result.truncated) {
        onNotify('Response reached the single-turn output limit. Tap Continue Response to finish.');
      }
      await persistConversation(workingConv);
    } catch (err) {
      if (activeConvIdRef.current !== targetConvId) return;

      if ((err as Error).name === 'AbortError') {
        workingConv = {
          ...workingConv,
          messages: workingConv.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: accText || '*Response generation stopped.*',
                  finishReason: 'INTERRUPTED',
                  incompleteReason: accText ? 'interrupted' : null,
                }
              : m
          ),
          updatedAt: new Date().toISOString(),
        };
        onUpdateConversation(workingConv);
        await persistConversation(workingConv);
      } else if (err instanceof StreamInterruptedError && accText.trim().length > 0) {
        onNotify('Connection interrupted before completion. Tap Continue Response to finish.', 'error');
        workingConv = {
          ...workingConv,
          messages: workingConv.messages.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: accText,
                  finishReason: 'INTERRUPTED',
                  incompleteReason: 'network',
                }
              : m
          ),
          updatedAt: new Date().toISOString(),
        };
        onUpdateConversation(workingConv);
        await persistConversation(workingConv);
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to reach Gemini AI.';
        onNotify(msg, 'error');
        setErrorMsgIds((prev) => ({ ...prev, [assistantMsgId]: true }));
        workingConv = {
          ...workingConv,
          messages: workingConv.messages.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: accText || msg, finishReason: 'ERROR', incompleteReason: null }
              : m
          ),
          updatedAt: new Date().toISOString(),
        };
        onUpdateConversation(workingConv);
      }
    } finally {
      sendingLockRef.current = false;
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const handleContinueResponse = async (assistantIndex: number) => {
    if (isOffline) {
      onNotify('You appear to be offline. Reconnect to continue the response.', 'error');
      return;
    }
    if (sendingLockRef.current || streaming) return;

    const partialMsg = conversation.messages[assistantIndex];
    if (!partialMsg || partialMsg.role !== 'assistant' || !partialMsg.content.trim()) return;

    const prefix = conversation.messages.slice(0, assistantIndex);
    const precedingUser = [...prefix].reverse().find((m) => m.role === 'user');
    if (!precedingUser) return;
    const priorBeforeUser = prefix.slice(0, prefix.lastIndexOf(precedingUser));

    sendingLockRef.current = true;
    setStreaming(true);

    const targetConvId = conversation.id;
    const baseText = partialMsg.content;
    const baseSources = [...(partialMsg.sources || [])];
    let continuationText = '';
    let resolvedModel = partialMsg.modelUsed || '';

    const controller = new AbortController();
    abortRef.current = controller;

    let workingConv: Conversation = {
      ...conversation,
      messages: conversation.messages.map((m) =>
        m.id === partialMsg.id ? { ...m, incompleteReason: null } : m
      ),
    };
    onUpdateConversation(workingConv);

    try {
      const result = await streamChatRequest(
        {
          conversationId: targetConvId,
          prompt: precedingUser.content,
          mode: partialMsg.mode || conversation.mode,
          history: priorBeforeUser.map((m) => ({ role: m.role, content: m.content })),
          attachments: [],
          personalization,
          continueFrom: baseText,
        },
        (chunk) => {
          if (activeConvIdRef.current !== targetConvId) return;
          if (chunk.text) continuationText += chunk.text;
          if (chunk.model) resolvedModel = chunk.model;
          if (chunk.sources) {
            for (const s of chunk.sources) {
              if (!baseSources.some((x) => x.uri === s.uri)) baseSources.push(s);
            }
          }
          const needsSpace =
            continuationText.length > 0 &&
            !/[\s\n]$/.test(baseText) &&
            !/^[\s\n.,;:!?)]/.test(continuationText);
          const merged = `${baseText}${needsSpace ? ' ' : ''}${continuationText}`;
          workingConv = {
            ...workingConv,
            messages: workingConv.messages.map((m) =>
              m.id === partialMsg.id
                ? {
                    ...m,
                    content: merged,
                    sources: baseSources,
                    modelUsed: resolvedModel || m.modelUsed,
                  }
                : m
            ),
            updatedAt: new Date().toISOString(),
          };
          onUpdateConversation(workingConv);
        },
        controller.signal
      );

      if (activeConvIdRef.current !== targetConvId) return;

      const needsSpace =
        continuationText.length > 0 &&
        !/[\s\n]$/.test(baseText) &&
        !/^[\s\n.,;:!?)]/.test(continuationText);
      const finalMerged = `${baseText}${needsSpace ? ' ' : ''}${continuationText}`;

      workingConv = {
        ...workingConv,
        messages: workingConv.messages.map((m) =>
          m.id === partialMsg.id
            ? {
                ...m,
                content: finalMerged,
                finishReason: result.finishReason,
                incompleteReason: result.truncated ? 'truncated' : null,
              }
            : m
        ),
        updatedAt: new Date().toISOString(),
      };
      onUpdateConversation(workingConv);
      await persistConversation(workingConv);
    } catch (err) {
      if (activeConvIdRef.current !== targetConvId) return;
      const reason =
        (err as Error).name === 'AbortError'
          ? 'interrupted'
          : err instanceof StreamInterruptedError
            ? 'network'
            : 'network';
      if (reason === 'network') {
        onNotify(
          err instanceof Error ? err.message : 'Continuation interrupted before completing.',
          'error'
        );
      }
      workingConv = {
        ...workingConv,
        messages: workingConv.messages.map((m) =>
          m.id === partialMsg.id ? { ...m, incompleteReason: reason } : m
        ),
        updatedAt: new Date().toISOString(),
      };
      onUpdateConversation(workingConv);
      await persistConversation(workingConv);
    } finally {
      sendingLockRef.current = false;
      setStreaming(false);
      abortRef.current = null;
    }
  };

  const handleRegenerateAt = (assistantIndex: number) => {
    if (sendingLockRef.current || streaming || conversation.messages.length === 0) return;
    const prefix = conversation.messages.slice(0, assistantIndex);
    const precedingUser = [...prefix].reverse().find((m) => m.role === 'user');
    if (!precedingUser) return;
    const priorBeforeUser = prefix.slice(0, prefix.lastIndexOf(precedingUser));
    sendMessage(precedingUser.content, priorBeforeUser, precedingUser.mode || conversation.mode);
  };

  const handleSaveEditedUserMessage = (userIndex: number) => {
    const trimmed = editingText.trim();
    if (!trimmed || sendingLockRef.current || streaming) return;
    const targetUser = conversation.messages[userIndex];
    const prior = conversation.messages.slice(0, userIndex);
    setEditingMsgId(null);
    setEditingText('');
    sendMessage(trimmed, prior, targetUser?.mode || conversation.mode);
  };

  const handleClearConversation = async () => {
    if (streaming) {
      abortRef.current?.abort();
    }
    const cleared: Conversation = {
      ...conversation,
      title: 'New Conversation',
      messages: [],
      updatedAt: new Date().toISOString(),
    };
    setConfirmClear(false);
    setEditingMsgId(null);
    setErrorMsgIds({});
    onUpdateConversation(cleared);
    await persistConversation(cleared);
    onNotify('Conversation cleared.');
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      onNotify('Clipboard access denied by browser.', 'error');
    }
  };

  const handleShareMessage = async (text: string) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${conversation.title} — GENIUS AI`,
          text,
        });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      onNotify('Response copied to clipboard for sharing.');
    } catch {
      onNotify('Could not copy response.', 'error');
    }
  };

  const handleFeedback = async (msgId: string, rating: 'up' | 'down') => {
    const nextMsgs = conversation.messages.map((m) =>
      m.id === msgId ? { ...m, feedback: m.feedback === rating ? null : rating } : m
    );
    const updated: Conversation = {
      ...conversation,
      messages: nextMsgs,
      updatedAt: new Date().toISOString(),
    };
    onUpdateConversation(updated);
    await persistConversation(updated);
    const newVal = nextMsgs.find((m) => m.id === msgId)?.feedback;
    if (newVal) {
      onNotify(
        newVal === 'up'
          ? 'Feedback noted — glad that was helpful.'
          : 'Feedback noted — tap Regenerate or ask me to refine it.'
      );
    }
  };

  const handleToggleMessageSave = async (msgId: string) => {
    const nextMsgs = conversation.messages.map((m) =>
      m.id === msgId ? { ...m, saved: !m.saved } : m
    );
    const hasSavedMsg = nextMsgs.some((m) => m.saved);
    const updated: Conversation = {
      ...conversation,
      isSaved: conversation.isSaved || hasSavedMsg,
      messages: nextMsgs,
      updatedAt: new Date().toISOString(),
    };
    onUpdateConversation(updated);
    await persistConversation(updated);
    onNotify('Response bookmark updated.');
  };

  const handleShareConversation = async () => {
    const transcript = [
      `# ${conversation.title}`,
      `Mode: ${conversation.mode} | GENIUS AI`,
      '',
      ...conversation.messages.map(
        (m) => `### ${m.role === 'user' ? 'You' : 'GENIUS AI'}\n${m.content}\n`
      ),
    ].join('\n');

    if (navigator.share) {
      try {
        await navigator.share({
          title: conversation.title,
          text: transcript,
        });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(transcript);
      onNotify('Conversation transcript copied to clipboard for sharing.');
    } catch {
      onNotify('Could not copy conversation.', 'error');
    }
  };

  const handleDownloadTranscript = () => {
    const transcript = [
      `# ${conversation.title}`,
      `Exported from GENIUS AI`,
      '',
      ...conversation.messages.map(
        (m) => `## ${m.role === 'user' ? 'User' : 'GENIUS AI'}\n\n${m.content}\n`
      ),
    ].join('\n');
    const blob = new Blob([transcript], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${conversation.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'genius-chat'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleVoiceRecord = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;
        setTranscribing(true);
        try {
          const reader = new FileReader();
          const base64 = await new Promise<string>((resolve, reject) => {
            reader.onload = () => {
              const s = String(reader.result || '');
              resolve(s.includes(',') ? s.split(',')[1] : s);
            };
            reader.onerror = () => reject(new Error('Audio read failed.'));
            reader.readAsDataURL(blob);
          });
          const res = await apiFetch<{ transcript: string }>('/api/gemini/transcribe', {
            method: 'POST',
            body: JSON.stringify({ base64Audio: base64, mimeType: blob.type || 'audio/webm' }),
          });
          if (res.transcript) {
            setInput((prev) => (prev ? `${prev} ${res.transcript}` : res.transcript));
          }
        } catch (err) {
          onNotify(err instanceof Error ? err.message : 'Voice transcription failed.', 'error');
        } finally {
          setTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      onNotify('Microphone access is needed for voice input.', 'error');
    }
  };

  const handleSpeakMessage = async (msgId: string, text: string) => {
    if (speakingId === msgId) {
      activeAudioRef.current?.pause();
      setSpeakingId(null);
      return;
    }
    activeAudioRef.current?.pause();
    setSpeakingId(msgId);
    try {
      const res = await apiFetch<{ base64Audio: string; mimeType: string }>('/api/gemini/tts', {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      const audio = new Audio(`data:${res.mimeType};base64,${res.base64Audio}`);
      activeAudioRef.current = audio;
      audio.onended = () => setSpeakingId(null);
      audio.onerror = () => setSpeakingId(null);
      await audio.play();
    } catch (err) {
      setSpeakingId(null);
      onNotify(err instanceof Error ? err.message : 'Speech playback unavailable.', 'error');
    }
  };

  const commitRename = async () => {
    setRenaming(false);
    const clean = draftTitle.trim();
    if (!clean || clean === conversation.title) {
      setDraftTitle(conversation.title);
      return;
    }
    const updated = { ...conversation, title: clean, updatedAt: new Date().toISOString() };
    onUpdateConversation(updated);
    await persistConversation(updated);
  };

  const toggleSaveConversation = async () => {
    const updated = {
      ...conversation,
      isSaved: !conversation.isSaved,
      updatedAt: new Date().toISOString(),
    };
    onUpdateConversation(updated);
    await persistConversation(updated);
    onNotify(
      updated.isSaved ? 'Conversation saved to your library.' : 'Removed from saved library.'
    );
  };

  const isEmpty = conversation.messages.length === 0;

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-[#FFFDF9] dark:bg-[#211B1B]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      {/* Hidden File Inputs */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => handleFilesSelected(e.target.files)}
      />
      <input
        ref={docInputRef}
        type="file"
        accept=".pdf,.txt,.md,.csv,.json,.ts,.tsx,.js,.py,.html,.css,application/pdf,text/*"
        multiple
        className="hidden"
        onChange={(e) => handleFilesSelected(e.target.files)}
      />

      {/* Conversation Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFD2C1] bg-[#FFFDF9]/95 px-3.5 py-2.5 backdrop-blur-sm sm:px-6 dark:border-[#42352F] dark:bg-[#211B1B]/95">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {renaming ? (
            <input
              autoFocus
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                if (e.key === 'Escape') {
                  setDraftTitle(conversation.title);
                  setRenaming(false);
                }
              }}
              className="w-full max-w-xs rounded-lg border border-[#D8B77C] bg-[#FFFDF9] px-2.5 py-1 text-sm font-medium text-[#211B1B] focus:outline-none dark:bg-[#302626] dark:text-[#F3E9DC]"
            />
          ) : (
            <button
              type="button"
              onClick={() => setRenaming(true)}
              className="group flex min-w-0 items-center gap-1.5 text-left"
              title="Rename conversation"
            >
              <span className="truncate text-sm font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                {conversation.title}
              </span>
              <Pencil className="h-3.5 w-3.5 shrink-0 text-[#846128] opacity-60 transition group-hover:opacity-100 dark:text-[#D8B77C]" />
            </button>
          )}
        </div>

        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto sm:flex-wrap sm:gap-1.5 sm:overflow-visible">
          {confirmClear ? (
            <div className="surface-blush flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs">
              <span className="font-medium">Clear messages?</span>
              <button
                type="button"
                onClick={handleClearConversation}
                className="rounded-lg bg-[#805D68] px-2 py-0.5 font-semibold text-[#FFFDF9] transition hover:opacity-90"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg px-1.5 py-0.5 font-medium text-[#42352F] hover:text-[#211B1B] dark:text-[#F3E9DC]"
              >
                Cancel
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={onOpenVoiceAssistant}
                title="Live Voice Assistant"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-semibold text-[#211B1B] transition hover:border-[#D8B77C] whitespace-nowrap shrink-0 dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC] dark:hover:border-[#D8B77C]/60"
              >
                <AudioLines className="h-3.5 w-3.5 text-[#805D68] dark:text-[#D8B77C]" />
                <span className="hidden sm:inline">Voice AI</span>
              </button>

              <button
                type="button"
                onClick={onOpenSettings}
                title="Intelligence & Memory Settings"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-medium text-[#42352F] transition hover:border-[#D8B77C] whitespace-nowrap shrink-0 dark:border-[#42352F] dark:bg-[#302626] dark:text-[#D9CCBE] dark:hover:border-[#D8B77C]/50"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#846128] dark:text-[#D8B77C]" />
                <span className="hidden md:inline">
                  {personalization.preferredModel === 'auto'
                    ? 'Auto Model'
                    : formatModelLabel(personalization.preferredModel)}
                </span>
              </button>

              <button
                type="button"
                onClick={toggleSaveConversation}
                title="Save conversation"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                  conversation.isSaved
                    ? 'border-[#D8B77C] bg-[#F3E9DC] text-[#211B1B] dark:bg-[#3A2E2B] dark:text-[#E8CEA0]'
                    : 'border-[#DFD2C1] bg-[#FFFDF9] text-[#42352F] hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#D9CCBE]'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{conversation.isSaved ? 'Saved' : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={handleShareConversation}
                disabled={isEmpty}
                title="Share conversation"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-medium text-[#42352F] transition hover:border-[#D8B77C] disabled:opacity-40 whitespace-nowrap shrink-0 dark:border-[#42352F] dark:bg-[#302626] dark:text-[#D9CCBE]"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Share</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadTranscript}
                disabled={isEmpty}
                title="Export Markdown"
                className="hidden items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-medium text-[#42352F] transition hover:border-[#D8B77C] disabled:opacity-40 sm:inline-flex whitespace-nowrap shrink-0 dark:border-[#42352F] dark:bg-[#302626] dark:text-[#D9CCBE]"
              >
                <Download className="h-3.5 w-3.5" />
              </button>

              {!isEmpty && (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  title="Clear messages"
                  aria-label="Clear conversation messages"
                  className="inline-flex items-center gap-1 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-medium text-[#42352F] transition hover:border-[#D8B77C] whitespace-nowrap shrink-0 dark:border-[#42352F] dark:bg-[#302626] dark:text-[#D9CCBE]"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">Clear</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onDeleteConversation(conversation.id)}
                title="Delete conversation"
                aria-label="Delete conversation"
                className="inline-flex items-center justify-center rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] p-1.5 text-xs font-medium text-[#805D68] transition hover:border-[#805D68] hover:bg-[#805D68]/10 whitespace-nowrap shrink-0 dark:border-[#42352F] dark:bg-[#302626] dark:text-[#E5C9D2] dark:hover:bg-[#805D68]/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={onNewChat}
                className="btn-obsidian ml-0.5 rounded-xl px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0"
              >
                New Chat
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-[#DFD2C1]/80 bg-[#FFFDF9] px-3.5 py-2 sm:px-6 dark:border-[#42352F] dark:bg-[#211B1B]">
        {CHAT_MODES.map((m) => {
          const Icon = m.icon;
          const active = conversation.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onUpdateConversation({ ...conversation, mode: m.id })}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#211B1B] text-[#F3E9DC] shadow-xs dark:bg-[#D8B77C] dark:text-[#211B1B]'
                  : 'text-[#42352F] hover:bg-[#F3E9DC] hover:text-[#211B1B] dark:text-[#D9CCBE] dark:hover:bg-[#302626] dark:hover:text-[#F3E9DC]'
              }`}
            >
              <Icon
                className={`h-3.5 w-3.5 ${
                  active ? 'text-[#D8B77C] dark:text-[#211B1B]' : 'text-[#846128] dark:text-[#D8B77C]'
                }`}
              />
              <span>{m.label}</span>
            </button>
          );
        })}
      </div>

      {/* Open, Spacious Centered Conversation Area */}
      <div
        ref={scrollContainerRef}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-6 [-webkit-overflow-scrolling:touch] sm:px-6 sm:py-8"
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-4 z-20 flex items-center justify-center rounded-3xl border-2 border-dashed border-[#D8B77C] bg-[#FFFDF9]/92 backdrop-blur-sm dark:bg-[#302626]/92">
            <div className="text-center">
              <Paperclip className="mx-auto h-8 w-8 text-[#846128] dark:text-[#E8CEA0]" />
              <p className="mt-2 text-sm font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                Drop images, PDFs, or documents to attach
              </p>
            </div>
          </div>
        )}

        <div className={`mx-auto w-full max-w-3xl ${isEmpty ? 'flex min-h-full flex-col justify-center' : ''}`}>
          {isEmpty ? (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-8 py-4"
            >
              {/* Luxury Welcome Screen */}
              <div className="mx-auto max-w-2xl text-center">
                <div className="inline-flex items-center gap-3 rounded-2xl border border-[#D8B77C]/50 bg-[#FFFDF9] px-3.5 py-2 shadow-xs dark:border-[#42352F] dark:bg-[#302626]">
                  <img
                    src="/src/assets/images/genius_emblem_pearl_1796889480371.jpg"
                    alt="GENIUS AI Emblem"
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 rounded-xl border border-[#D8B77C]/55 object-cover"
                  />
                  <div className="text-left">
                    <p className="text-sm font-semibold tracking-tight text-[#211B1B] font-display dark:text-[#F3E9DC]">
                      GENIUS AI
                    </p>
                    <p className="text-[10px] font-semibold tracking-widest text-[#846128] uppercase dark:text-[#E8CEA0]">
                      THINK BEYOND. ACHIEVE MORE.
                    </p>
                  </div>
                </div>

                <h1 className="mt-6 text-2xl font-semibold tracking-tight text-[#211B1B] sm:text-4xl font-display text-balance dark:text-[#F3E9DC]">
                  Hello! I&apos;m GENIUS AI. What would you like to explore today?
                </h1>

                <p className="mt-3 text-sm leading-relaxed text-[#42352F] sm:text-base dark:text-[#D9CCBE]">
                  Your intelligent companion for questions, ideas, creativity, learning, research and endless possibilities.
                </p>
              </div>

              {/* Clean Suggested Prompts */}
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {SUGGESTED_PROMPTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => sendMessage(item.prompt, [], item.mode)}
                      className="group flex items-start gap-3 rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-3.5 text-left transition hover:border-[#D8B77C] hover:bg-[#F3E9DC]/55 dark:border-[#42352F] dark:bg-[#302626] dark:hover:border-[#D8B77C]/70 dark:hover:bg-[#382C2B]"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#D8B77C]/30 bg-[#F3E9DC] text-[#805D68] transition group-hover:border-[#D8B77C] group-hover:bg-[#D8B77C] group-hover:text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#E8CEA0] dark:group-hover:bg-[#D8B77C] dark:group-hover:text-[#211B1B]">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                          {item.label}
                        </span>
                        <span className="mt-0.5 block text-xs text-[#705D54] dark:text-[#A99B8F]">
                          {item.subtitle}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          ) : (
            <div className="space-y-8 pb-4">
              {conversation.messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const isEditingThis = isUser && editingMsgId === msg.id;
                const isLastStreaming =
                  !isUser && streaming && idx === conversation.messages.length - 1;
                const isErrorTurn = Boolean(errorMsgIds[msg.id]);

                if (isUser) {
                  /* Open Right-Aligned User Message — No Enclosed Box/Card/Heavy Border */
                  return (
                    <div key={msg.id} className="group flex justify-end">
                      <div className="flex max-w-[88%] flex-col items-end sm:max-w-[74%]">
                        {isEditingThis ? (
                          <div className="w-full min-w-[260px] rounded-2xl border border-[#D8B77C] bg-[#FFFDF9] p-3 sm:min-w-[380px] dark:bg-[#302626]">
                            <textarea
                              autoFocus
                              rows={3}
                              spellCheck={true}
                              autoCorrect="on"
                              autoCapitalize="sentences"
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                                  e.preventDefault();
                                  handleSaveEditedUserMessage(idx);
                                }
                                if (e.key === 'Escape') {
                                  setEditingMsgId(null);
                                }
                              }}
                              className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-[#211B1B] focus:outline-none dark:text-[#F3E9DC]"
                            />
                            <div className="mt-2 flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMsgId(null)}
                                className="rounded-xl px-3 py-1.5 text-xs font-medium text-[#42352F] hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#211B1B]"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={!editingText.trim() || streaming}
                                onClick={() => handleSaveEditedUserMessage(idx)}
                                className="btn-obsidian rounded-xl px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
                              >
                                Save &amp; Resend
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="mb-1.5 flex flex-wrap justify-end gap-1.5 select-none">
                                {msg.attachments.map((att) => (
                                  <span
                                    key={att.id}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8B77C]/40 bg-[#F3E9DC] px-2 py-0.5 text-xs text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                                  >
                                    <FileText className="h-3 w-3 text-[#846128] dark:text-[#D8B77C]" />
                                    <span className="max-w-[160px] truncate">{att.name}</span>
                                    <span className="text-[10px] text-[#705D54] dark:text-[#A99B8F]">
                                      {formatBytes(att.sizeBytes)}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            )}

                            <p className="whitespace-pre-wrap break-words text-right text-[15.5px] leading-[1.68] font-medium text-[#211B1B] sm:text-[16px] dark:text-[#F3E9DC]">
                              {msg.content}
                            </p>

                            <div className="mt-1 flex select-none items-center gap-2 text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                              <button
                                type="button"
                                disabled={streaming}
                                onClick={() => {
                                  setEditingMsgId(msg.id);
                                  setEditingText(msg.content);
                                }}
                                title="Edit and resend message"
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 opacity-80 transition hover:bg-[#F3E9DC] hover:text-[#211B1B] disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 dark:hover:bg-[#302626] dark:hover:text-[#F3E9DC]"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopy(msg.id, msg.content)}
                                title="Copy message"
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 opacity-80 transition hover:bg-[#F3E9DC] hover:text-[#211B1B] sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 dark:hover:bg-[#302626] dark:hover:text-[#F3E9DC]"
                              >
                                {copiedId === msg.id ? (
                                  <Check className="h-3 w-3 text-[#22C55E]" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                              </button>
                              <span className="inline-flex items-center gap-1.5 tabular-nums">
                                {user?.avatarUrl && (
                                  <img
                                    src={user.avatarUrl}
                                    alt=""
                                    className="h-4 w-4 rounded-full border border-[#D8B77C]/50 object-cover"
                                  />
                                )}
                                <span>
                                  You · {formatTimestamp(msg.createdAt)}
                                </span>
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  );
                }

                /* Left-Aligned Open Editorial GENIUS AI Response */
                return (
                  <article key={msg.id} className="group flex flex-col items-start">
                    <div className="mb-2 flex select-none items-center gap-2 text-xs">
                      <img
                        src="/src/assets/images/genius_emblem_pearl_1796889480371.jpg"
                        alt=""
                        aria-hidden="true"
                        referrerPolicy="no-referrer"
                        className="h-6 w-6 rounded-full border border-[#D8B77C]/55 object-cover"
                      />
                      <span className="font-semibold tracking-tight text-[#211B1B] dark:text-[#F3E9DC]">
                        GENIUS AI
                      </span>
                      {msg.modelUsed && (
                        <span className="text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                          · {formatModelLabel(msg.modelUsed)}
                        </span>
                      )}
                      <span className="text-[11px] text-[#705D54] tabular-nums dark:text-[#A99B8F]">
                        · {formatTimestamp(msg.createdAt)}
                      </span>
                    </div>

                    <div className="w-full min-w-0 pl-0 sm:pl-8">
                      {!msg.content && isLastStreaming ? (
                        <div
                          className="flex select-none items-center gap-2.5 py-1.5 text-xs text-[#42352F] dark:text-[#D9CCBE]"
                          aria-label="GENIUS AI is thinking"
                        >
                          <span className="flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#D8B77C] animate-bounce [animation-delay:-0.24s]" />
                            <span className="h-1.5 w-1.5 rounded-full bg-[#E8CEA0] animate-bounce [animation-delay:-0.12s]" />
                            <span className="h-1.5 w-1.5 rounded-full bg-[#D8B77C] animate-bounce" />
                          </span>
                          <span>Thinking through your request...</span>
                        </div>
                      ) : !msg.content || isErrorTurn ? (
                        <div className="surface-blush rounded-2xl border p-4 text-sm">
                          <div className="flex items-start gap-2.5">
                            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                            <div className="min-w-0 flex-1 space-y-2">
                              <p className="leading-relaxed">
                                {msg.content ||
                                  'The response did not return content. Please retry your request.'}
                              </p>
                              <button
                                type="button"
                                onClick={() => handleRegenerateAt(idx)}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8B77C]/55 bg-[#FFFDF9] px-3 py-1.5 text-xs font-semibold text-[#211B1B] transition hover:bg-[#F3E9DC] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                <span>Retry Request</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <MarkdownRenderer content={msg.content} />
                          {isLastStreaming && (
                            <span
                              aria-hidden="true"
                              className="ml-1 inline-block h-4 w-1.5 translate-y-0.5 rounded-full bg-[#D8B77C] animate-pulse"
                            />
                          )}
                          {!isLastStreaming && msg.incompleteReason && (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D8B77C]/45 bg-[#F3E9DC]/75 px-3.5 py-2.5 text-xs dark:border-[#D8B77C]/35 dark:bg-[#302626]">
                              <span className="font-medium text-[#42352F] dark:text-[#E8CEA0]">
                                {msg.incompleteReason === 'truncated'
                                  ? 'Response paused at length limit before finishing.'
                                  : msg.incompleteReason === 'network'
                                    ? 'Connection was interrupted before the response completed.'
                                    : 'Response generation was stopped before completion.'}
                              </span>
                              <button
                                type="button"
                                disabled={streaming}
                                onClick={() => handleContinueResponse(idx)}
                                className="btn-champagne inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                              >
                                <Sparkles className="h-3.5 w-3.5" />
                                <span>Continue Response</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-4 select-none border-t border-[#DFD2C1] pt-3 dark:border-[#42352F]">
                          <p className="mb-2 text-[11px] font-semibold tracking-wide text-[#846128] uppercase dark:text-[#E8CEA0]">
                            Sources
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {msg.sources.map((src) => (
                              <a
                                key={src.uri}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex max-w-[260px] items-center gap-1.5 truncate rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-1 text-xs text-[#211B1B] transition hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                              >
                                <Globe className="h-3 w-3 shrink-0 text-[#846128] dark:text-[#D8B77C]" />
                                <span className="truncate">{src.title}</span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Discreet Professional Action Area */}
                      {msg.content && !isLastStreaming && !isErrorTurn && (
                        <div className="mt-3 flex select-none flex-wrap items-center justify-between gap-2 pt-1 opacity-85 transition-opacity sm:opacity-65 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleCopy(msg.id, msg.content)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#42352F] transition hover:bg-[#F3E9DC] hover:text-[#211B1B] dark:text-[#D9CCBE] dark:hover:bg-[#302626] dark:hover:text-[#F3E9DC]"
                            >
                              {copiedId === msg.id ? (
                                <Check className="h-3.5 w-3.5 text-[#22C55E]" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={streaming}
                              onClick={() => handleRegenerateAt(idx)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#42352F] transition hover:bg-[#F3E9DC] hover:text-[#211B1B] disabled:opacity-40 dark:text-[#D9CCBE] dark:hover:bg-[#302626] dark:hover:text-[#F3E9DC]"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>Regenerate</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleShareMessage(msg.content)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#42352F] transition hover:bg-[#F3E9DC] hover:text-[#211B1B] dark:text-[#D9CCBE] dark:hover:bg-[#302626] dark:hover:text-[#F3E9DC]"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                              <span>Share</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleFeedback(msg.id, 'up')}
                              aria-label="Helpful response"
                              title="Helpful"
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition hover:bg-[#F3E9DC] dark:hover:bg-[#302626] ${
                                msg.feedback === 'up'
                                  ? 'bg-[#F3E9DC] font-semibold text-[#846128] dark:bg-[#3A2E2B] dark:text-[#E8CEA0]'
                                  : 'text-[#42352F] dark:text-[#D9CCBE]'
                              }`}
                            >
                              <ThumbsUp className="h-3.5 w-3.5" />
                              <span className="sr-only sm:not-sr-only">Helpful</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleFeedback(msg.id, 'down')}
                              aria-label="Not helpful"
                              title="Not helpful"
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition hover:bg-[#805D68]/15 dark:hover:bg-[#805D68]/25 ${
                                msg.feedback === 'down'
                                  ? 'bg-[#805D68]/20 font-semibold text-[#805D68] dark:text-[#E5C9D2]'
                                  : 'text-[#42352F] dark:text-[#D9CCBE]'
                              }`}
                            >
                              <ThumbsDown className="h-3.5 w-3.5" />
                              <span className="sr-only sm:not-sr-only">Not helpful</span>
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleSpeakMessage(msg.id, msg.content)}
                              title={speakingId === msg.id ? 'Stop audio' : 'Read aloud'}
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition hover:bg-[#F3E9DC] dark:hover:bg-[#302626] ${
                                speakingId === msg.id
                                  ? 'font-semibold text-[#805D68] dark:text-[#E8CEA0]'
                                  : 'text-[#705D54] dark:text-[#A99B8F]'
                              }`}
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              <span className="hidden md:inline">
                                {speakingId === msg.id ? 'Stop' : 'Listen'}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleMessageSave(msg.id)}
                              title={msg.saved ? 'Saved response' : 'Bookmark response'}
                              aria-label={msg.saved ? 'Saved response' : 'Bookmark response'}
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs transition hover:bg-[#F3E9DC] dark:hover:bg-[#302626] ${
                                msg.saved
                                  ? 'font-semibold text-[#846128] dark:text-[#E8CEA0]'
                                  : 'text-[#705D54] dark:text-[#A99B8F]'
                              }`}
                            >
                              <Bookmark className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                if (!user) {
                                  onNotify('Sign in to submit a Trust & Safety review report.', 'error');
                                  return;
                                }
                                setReportingMsg(msg);
                                setReportReason('inaccurate');
                                setReportDetails('');
                              }}
                              title="Report issue or inaccuracy"
                              aria-label="Report response issue"
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#705D54] transition hover:bg-[#805D68]/15 hover:text-[#805D68] dark:text-[#A99B8F] dark:hover:bg-[#805D68]/25 dark:hover:text-[#E5C9D2]"
                            >
                              <Flag className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Anchored Auto-Expanding Chat Composer with Native Device Keyboard Support */}
      <div className="composer-safe shrink-0 border-t border-[#DFD2C1] bg-[#FFFDF9]/95 px-3.5 pt-3 backdrop-blur-md sm:px-6 dark:border-[#42352F] dark:bg-[#211B1B]/95">
        <div className="mx-auto max-w-3xl">
          {aiConfigured === false && (
            <div className="mb-2.5 flex items-start gap-2 rounded-xl border border-[#D8B77C]/70 bg-[#F3E9DC] px-3 py-2 text-xs font-medium text-[#42352F] dark:border-[#D8B77C]/35 dark:bg-[#302626] dark:text-[#E8CEA0]">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                GENIUS Brain is not connected to a model provider yet. Add{' '}
                <code className="font-mono text-[11px]">GEMINI_API_KEY</code> in Settings to enable
                live answers. Conversations, tools, voice and account features stay available.
              </span>
            </div>
          )}

          {isOffline && (
            <div className="surface-blush mb-2.5 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span>You are currently offline. Reconnect to send messages to GENIUS AI.</span>
            </div>
          )}

          {attachments.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="flex items-center gap-2 rounded-xl border border-[#D8B77C]/45 bg-[#F3E9DC] px-2.5 py-1.5 text-xs dark:border-[#42352F] dark:bg-[#302626]"
                >
                  {att.previewUrl ? (
                    <img
                      src={att.previewUrl}
                      alt={att.name}
                      className="h-7 w-7 rounded-md object-cover"
                    />
                  ) : (
                    <FileText className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                  )}
                  <span className="max-w-[140px] truncate font-medium text-[#211B1B] dark:text-[#F3E9DC]">
                    {att.name}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                    }
                    className="rounded-full p-0.5 text-[#705D54] hover:bg-[#805D68]/20 hover:text-[#211B1B] dark:text-[#A99B8F] dark:hover:text-[#F3E9DC]"
                    aria-label={`Remove ${att.name}`}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2 rounded-[26px] border border-[#DFD2C1] bg-[#FFFDF9] p-2 shadow-[0_12px_32px_-16px_rgba(33,27,27,0.18)] transition focus-within:border-[#D8B77C] focus-within:ring-2 focus-within:ring-[#D8B77C]/20 dark:border-[#42352F] dark:bg-[#302626] dark:shadow-[0_14px_34px_-16px_rgba(0,0,0,0.55)]">
            {/* Plus (+) Attachments & Tools Button */}
            <PlusMenu
              open={plusOpen}
              onToggle={() => setPlusOpen((v) => !v)}
              onClose={() => setPlusOpen(false)}
              onOpenCamera={() => setCameraOpen(true)}
              onOpenGallery={() => imageInputRef.current?.click()}
              onOpenDocuments={() => docInputRef.current?.click()}
              onOpenImageGen={() => onOpenTool('image_generator')}
              onOpenVoiceAssistant={onOpenVoiceAssistant}
              onStartVoiceInput={handleToggleVoiceRecord}
              onSelectMode={(mode) => {
                onUpdateConversation({ ...conversation, mode });
                onNotify(`Switched chat to ${mode} mode.`);
              }}
              onOpenAllTools={(tool) => onOpenTool(tool)}
            />

            <textarea
              ref={composerRef}
              rows={1}
              spellCheck={true}
              autoCorrect="on"
              autoCapitalize="sentences"
              enterKeyHint="send"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onFocus={() => {
                if (!isEmpty) {
                  setTimeout(() => {
                    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                  }, 150);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder={
                transcribing
                  ? 'Transcribing voice input...'
                  : recording
                    ? 'Listening... Tap microphone to finish'
                    : 'Ask GENIUS AI anything...'
              }
              className="max-h-[180px] min-h-[44px] flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2.5 text-[15px] leading-relaxed text-[#211B1B] placeholder:text-[#705D54] focus:outline-none sm:text-[15.5px] dark:text-[#F3E9DC] dark:placeholder:text-[#A99B8F]"
            />

            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={onOpenVoiceAssistant}
                title="Live Voice Assistant conversation"
                aria-label="Open Voice Assistant"
                className="flex h-10 w-10 items-center justify-center rounded-2xl text-[#805D68] transition hover:bg-[#F3E9DC] sm:h-11 sm:w-11 dark:text-[#D8B77C] dark:hover:bg-[#211B1B]"
              >
                <AudioLines className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleToggleVoiceRecord}
                title={recording ? 'Stop voice input' : 'Microphone voice input'}
                aria-label={recording ? 'Stop voice input' : 'Voice input'}
                className={`flex h-10 w-10 items-center justify-center rounded-2xl transition sm:h-11 sm:w-11 ${
                  recording
                    ? 'bg-[#805D68] text-[#FFFDF9]'
                    : 'text-[#42352F] hover:bg-[#F3E9DC] hover:text-[#211B1B] dark:text-[#D9CCBE] dark:hover:bg-[#211B1B] dark:hover:text-[#E8CEA0]'
                }`}
              >
                {transcribing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : recording ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>

              {streaming ? (
                <button
                  type="button"
                  onClick={() => abortRef.current?.abort()}
                  aria-label="Stop generating"
                  title="Stop generating"
                  className="btn-obsidian flex h-10 w-10 items-center justify-center rounded-2xl sm:h-11 sm:w-11"
                >
                  <Square className="h-4 w-4 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isOffline || (!input.trim() && attachments.length === 0)}
                  onClick={() => sendMessage()}
                  aria-label="Send message"
                  title="Send message"
                  className="btn-obsidian flex h-10 w-10 items-center justify-center rounded-2xl disabled:opacity-35 sm:h-11 sm:w-11"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <p className="composer-hint mt-1.5 hidden select-none text-center text-[11px] text-[#705D54] sm:block dark:text-[#A99B8F]">
            Enter to send · Shift + Enter for new line · Verify critical medical, legal, or financial decisions.
          </p>
        </div>
      </div>

      <CameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(att) => setAttachments((prev) => [...prev, att].slice(0, 6))}
      />

      {/* Trust & Safety Reporting Modal */}
      {reportingMsg && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Report AI Response"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#211B1B]/75 p-4 backdrop-blur-sm"
        >
          <div className="surface-porcelain w-full max-w-md rounded-3xl p-6">
            <div className="flex items-center justify-between border-b border-[#DFD2C1] pb-3 dark:border-[#42352F]">
              <div className="flex items-center gap-2">
                <Flag className="h-4 w-4 text-[#805D68] dark:text-[#E5C9D2]" />
                <h2 className="text-base font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                  Trust &amp; Safety Report
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setReportingMsg(null)}
                aria-label="Close report modal"
                className="rounded-lg p-1.5 text-[#42352F] hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#211B1B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSubmittingReport(true);
                try {
                  const res = await apiFetch<{ message: string }>('/api/reports', {
                    method: 'POST',
                    body: JSON.stringify({
                      conversationId: conversation.id,
                      messageId: reportingMsg.id,
                      reason: reportReason,
                      details: reportDetails,
                      excerpt: reportingMsg.content.slice(0, 350),
                    }),
                  });
                  onNotify(res.message);
                  setReportingMsg(null);
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Failed to submit report.', 'error');
                } finally {
                  setSubmittingReport(false);
                }
              }}
              className="mt-4 space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                  Issue Category
                </label>
                <select
                  value={reportReason}
                  onChange={(e) =>
                    setReportReason(
                      e.target.value as 'inaccurate' | 'harmful' | 'privacy' | 'bias' | 'other'
                    )
                  }
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                >
                  <option value="inaccurate">Factual Inaccuracy / Unverified Claim</option>
                  <option value="harmful">Unsafe or Harmful Content</option>
                  <option value="privacy">Privacy / Sensitive Data Concern</option>
                  <option value="bias">Bias or Unfair Output</option>
                  <option value="other">Other Quality Concern</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                  Details (Optional)
                </label>
                <textarea
                  rows={3}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Describe what went wrong so our team can review..."
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] p-3 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReportingMsg(null)}
                  className="rounded-xl px-4 py-2 text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingReport}
                  className="btn-obsidian rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {submittingReport ? 'Submitting...' : 'Submit Report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
