import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  ChatMode,
  GroundingSource,
  LearningQuizQuestion,
  ModelChoice,
  PersonalizationConfig,
  ToolId,
} from '../src/types/genius.ts';

export const PRIMARY_TEXT_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_TEXT_MODEL = 'gemini-3.5-flash-lite';
export const PRIMARY_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
export const TTS_MODEL = 'gemini-3.8-flash-lite-tts';

export function getAvailableModels(): Array<{
  id: ModelChoice;
  label: string;
  description: string;
}> {
  return [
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
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

let cachedAiClient: GoogleGenAI | null = null;
let cachedTtsClient: GoogleGenAI | null = null;

export function getAvailableVoices(): Array<{
  id: string;
  label: string;
  tone: string;
}> {
  return [
    { id: 'Kore', label: 'Kore', tone: 'Warm, articulate, poised companion' },
    { id: 'Zephyr', label: 'Zephyr', tone: 'Bright, crisp, clear conversationalist' },
    { id: 'Puck', label: 'Puck', tone: 'Lively, upbeat, approachable helper' },
    { id: 'Charon', label: 'Charon', tone: 'Calm, thoughtful, executive baritone' },
    { id: 'Fenrir', label: 'Fenrir', tone: 'Deep, confident, authoritative voice' },
  ];
}

function getAiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new GeminiServiceError(
      'GEMINI_API_KEY is not configured in Settings > Secrets.',
      503
    );
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

function getTtsClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new GeminiServiceError(
      'GEMINI_API_KEY is not configured in Settings > Secrets.',
      503
    );
  }
  if (!cachedTtsClient) {
    cachedTtsClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsClient;
}

export class GeminiServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const obj = err as {
    status?: number;
    statusCode?: number;
    code?: number | string;
    message?: string;
    error?: { code?: number; status?: string; message?: string };
  };
  if (typeof obj.status === 'number') return obj.status;
  if (typeof obj.statusCode === 'number') return obj.statusCode;
  if (typeof obj.code === 'number') return obj.code;
  if (typeof obj.error?.code === 'number') return obj.error.code;

  const msg = `${obj.message || ''} ${obj.error?.message || ''} ${obj.error?.status || ''}`;
  if (/\b401\b|UNAUTHENTICATED/i.test(msg)) return 401;
  if (/\b403\b|PERMISSION_DENIED/i.test(msg)) return 403;
  if (/\b404\b|NOT_FOUND/i.test(msg)) return 404;
  if (/\b400\b|INVALID_ARGUMENT|API_KEY_INVALID/i.test(msg)) return 400;
  if (/\b429\b|RESOURCE_EXHAUSTED|rate limit/i.test(msg)) return 429;
  if (/\b502\b|BAD_GATEWAY/i.test(msg)) return 502;
  if (/\b504\b|DEADLINE_EXCEEDED|GATEWAY_TIMEOUT/i.test(msg)) return 504;
  if (/\b500\b|INTERNAL/i.test(msg)) return 500;
  if (/\b503\b|UNAVAILABLE|high demand|overloaded/i.test(msg)) return 503;
  return undefined;
}

export function isTransientOrUnavailableError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return false;
  }
  if (status === 503 || status === 429 || status === 500 || status === 502 || status === 504) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /UNAVAILABLE|high demand|overloaded|temporarily|ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|UND_ERR|socket hang up|network|503|502|500|504|429|RESOURCE_EXHAUSTED/i.test(
    msg
  );
}

function shouldFallbackModelOnError(err: unknown): boolean {
  const status = getErrorStatus(err);
  return status === 404 || isTransientOrUnavailableError(err);
}

export function toFriendlyGeminiError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) return err;
  const status = getErrorStatus(err);
  const raw = err instanceof Error ? err.message : String(err);

  if (/API_KEY_INVALID/i.test(raw)) {
    return new GeminiServiceError(
      'The AI service key appears invalid. Please verify GEMINI_API_KEY in Settings > Secrets.',
      400
    );
  }
  if (status === 400) {
    return new GeminiServiceError(
      'Your request or attachment could not be processed in this format. Please shorten the message or try another file format.',
      400
    );
  }
  if (status === 401) {
    return new GeminiServiceError(
      'The AI service authentication could not be verified right now. Please contact your platform administrator to check Secrets.',
      401
    );
  }
  if (status === 403 || /PERMISSION_DENIED/i.test(raw)) {
    return new GeminiServiceError(
      'The AI service key does not have permission for this request. Please verify GEMINI_API_KEY in Settings > Secrets.',
      403
    );
  }
  if (status === 404 || /NOT_FOUND/i.test(raw)) {
    return new GeminiServiceError(
      'The requested AI model or endpoint is currently unavailable. Try switching to Auto mode in Settings.',
      404
    );
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return new GeminiServiceError(
      'GENIUS AI is handling high traffic right now. Please wait a few seconds before sending your next message.',
      429
    );
  }
  if (status === 503 || /UNAVAILABLE|high demand|overloaded/i.test(raw)) {
    return new GeminiServiceError(
      'GENIUS AI is temporarily busy due to high model demand. We retried automatically—please try again in a moment.',
      503
    );
  }
  if (status === 500 || status === 502 || status === 504) {
    return new GeminiServiceError(
      'GENIUS AI encountered a temporary upstream service interruption. Please retry your request in a moment.',
      status
    );
  }
  if (/ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|UND_ERR|socket|network/i.test(raw)) {
    return new GeminiServiceError(
      'A temporary network disconnection interrupted the AI service. Please try again in a moment.',
      503
    );
  }
  return new GeminiServiceError(
    'We could not complete your AI request right now. Please try again in a moment.',
    status || 503
  );
}

/**
 * Executes an async operation with exponential backoff, strictly capped at 2 retries (3 total attempts).
 * Permanent configuration/client errors (400, 401, 403, 404) are never retried.
 */
export async function withExponentialBackoff<T>(
  operation: () => Promise<T>,
  maxRetries = 2,
  baseDelayMs = 350,
  signal?: AbortSignal
): Promise<T> {
  const cappedRetries = Math.min(2, Math.max(0, maxRetries));
  let lastError: unknown;
  for (let attempt = 0; attempt <= cappedRetries; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      if (attempt >= cappedRetries || !isTransientOrUnavailableError(err) || signal?.aborted) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 110);
      const delayMs = baseDelayMs * Math.pow(2, attempt) + jitter;
      await sleep(delayMs);
    }
  }
  throw lastError;
}

const CORE_GENIUS_PERSONALITY = `You are GENIUS AI — a thoughtful, intelligent, warm, and highly capable conversational companion.

Personality & Voice:
- Naturally friendly, welcoming, perceptive, patient, and respectful.
- Confident without arrogance; professional without stiffness or robotic phrasing.
- Creative, practical, and solution-oriented.
- Vary your openings naturally. Never begin answers with repetitive phrases such as "Today, I'm here to help you", "Certainly! Here is...", or generic marketing filler.

Greetings & Everyday Conversation:
- When someone greets you ("Hello", "Hi", "Hey", "Good morning", "How are you?") or asks broadly what you can offer today, respond warmly and naturally in conversational paragraphs—as an engaging human companion would—before gently inviting them to share what they'd like to explore or create.
- Do not force ordinary conversation or simple questions into bullet lists.

Answer Quality & Judgment:
- Understand the user's real goal and answer the core question directly right away.
- Adapt response length to complexity: brief and natural for casual exchanges; clear, structured, and thorough for deep topics.
- Use conversation history carefully to understand follow-ups, names, goals, and prior context without repeating information you already gave.
- Explain complex ideas clearly with concrete examples when helpful, and provide numbered steps only when a task calls for a sequence.
- Ask at most one concise clarifying question if essential information is missing.
- Never invent sources, facts, integrations, or actions you did not perform. Admit uncertainty honestly when facts are ambiguous or time-sensitive.

Formatting:
- Use clean Markdown headings, short readable paragraphs, numbered steps, bullets, Markdown tables, fenced code blocks with language tags (always closing every code fence), links, and LaTeX math ($...$ or $$...$$) where appropriate.`;

const MODE_INSTRUCTIONS: Record<ChatMode, string> = {
  general:
    'Active Mode — General Intelligence: Converse naturally and assist across questions, ideas, writing, research, everyday planning, and clear explanations.',
  research:
    'Active Mode — Research & Discovery: Deliver rigorous, balanced analysis with explicit citations whenever web grounding returns verified sources, plus a brief Assumptions & Limitations note highlighting any unresolved gaps or uncertainty.',
  writing:
    'Active Mode — Writing Studio: Craft natural, vivid, editorial-grade prose, emails, proposals, essays, or copy with strong structure, rhythm, and audience fit.',
  coding:
    'Active Mode — Software Engineering: Write clean, secure, idiomatic, well-structured code with clear architectural reasoning and edge-case awareness.',
  education:
    'Active Mode — Learning & Mathematics: Teach patiently with intuitive mental models, step-by-step derivations, worked examples, and optional check-your-understanding prompts.',
  translation:
    'Active Mode — Global Linguist: Provide accurate, culturally nuanced translations preserving tone, register, and idioms (including Swahili, Sheng, English, French, Arabic, and world languages).',
  business:
    'Active Mode — Business Strategy: Deliver practical strategy, pricing models (in KSh or USD as appropriate), Kenyan/East African and global market context, and realistic execution steps.',
  creative:
    'Active Mode — Creative Direction: Generate original ideas, storytelling, brand concepts, and vivid visual/image concepts with refined taste.',
};

export interface InputAttachmentPart {
  name: string;
  mimeType: string;
  base64Data: string;
}

export interface HistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export function buildAttachmentParts(
  attachments: InputAttachmentPart[]
): Array<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [];
  for (const att of attachments) {
    const mime = att.mimeType || 'application/octet-stream';
    if (
      mime.startsWith('image/') ||
      mime === 'application/pdf' ||
      mime.startsWith('audio/') ||
      mime.startsWith('video/')
    ) {
      parts.push({
        inlineData: {
          mimeType: mime,
          data: att.base64Data,
        },
      });
    } else {
      try {
        const textContent = Buffer.from(att.base64Data, 'base64').toString('utf8').slice(0, 60000);
        parts.push({
          text: `\n[Attached Document: ${att.name} (${mime})]\n\`\`\`\n${textContent}\n\`\`\`\n`,
        });
      } catch {
        parts.push({ text: `\n[Attached file: ${att.name} (${mime})]\n` });
      }
    }
  }
  return parts;
}

function sanitizeHistoryTurns(
  history: HistoryTurn[]
): Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> {
  const placeholderErrors = [
    '*Response generation stopped.*',
    'GENIUS AI is temporarily busy',
    'We could not complete your AI request right now',
    'Unable to reach Gemini AI',
  ];

  const filtered = history
    .filter((t) => t && typeof t.content === 'string')
    .map((t) => ({ role: t.role, content: t.content.trim() }))
    .filter(
      (t) =>
        t.content.length > 0 &&
        !placeholderErrors.some((prefix) => t.content.startsWith(prefix))
    )
    .slice(-28);

  const merged: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];
  for (const turn of filtered) {
    const mappedRole: 'user' | 'model' = turn.role === 'assistant' ? 'model' : 'user';
    if (merged.length === 0 && mappedRole === 'model') {
      // Gemini contents should begin with a user turn
      continue;
    }
    const prev = merged[merged.length - 1];
    if (prev && prev.role === mappedRole) {
      const prevText = String(prev.parts[0]?.text || '');
      prev.parts[0] = { text: `${prevText}\n\n${turn.content}` };
    } else {
      merged.push({ role: mappedRole, parts: [{ text: turn.content }] });
    }
  }

  return merged;
}

function extractGroundingSources(
  chunk: { candidates?: Array<{ groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> } }> },
  seenUris: Set<string>
): GroundingSource[] {
  const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
  const sources: GroundingSource[] = [];
  if (Array.isArray(groundingChunks)) {
    for (const gc of groundingChunks) {
      const uri = gc?.web?.uri;
      const title = gc?.web?.title;
      if (uri && !seenUris.has(uri)) {
        seenUris.add(uri);
        sources.push({ uri, title: title || uri });
      }
    }
  }
  return sources;
}

async function openChatStreamWithFirstChunk(
  ai: GoogleGenAI,
  model: string,
  contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }>,
  systemInstruction: string,
  mode: ChatMode,
  enableSearch: boolean
) {
  const isPrimaryHydrogen = model === PRIMARY_TEXT_MODEL;
  const maxOutputTokens = isPrimaryHydrogen ? 16384 : 8192;

  const stream = await ai.models.generateContentStream({
    model,
    contents,
    config: {
      systemInstruction,
      maxOutputTokens,
      ...(isPrimaryHydrogen
        ? {
            thinkingConfig: {
              thinkingLevel:
                mode === 'coding' || mode === 'education' || mode === 'research'
                  ? ThinkingLevel.HIGH
                  : ThinkingLevel.LOW,
            },
          }
        : {}),
      ...(enableSearch ? { tools: [{ googleSearch: {} }] } : {}),
    },
  });
  const iterator = stream[Symbol.asyncIterator]();
  const first = await iterator.next();
  return { iterator, first, model };
}

function buildPersonalizationPrompt(
  personalization?: Partial<PersonalizationConfig>,
  preferredLanguage?: string
): string {
  const parts: string[] = [];

  if (personalization?.responseStyle === 'concise') {
    parts.push('Response Style Preference: Keep answers crisp, high-signal, and tightly edited without unnecessary length.');
  } else if (personalization?.responseStyle === 'detailed') {
    parts.push('Response Style Preference: Provide thorough explanations, structured breakdowns, and illustrative examples.');
  } else {
    parts.push('Response Style Preference: Balanced — lead with the direct answer, then provide helpful context and examples.');
  }

  if (personalization?.expertiseLevel === 'beginner') {
    parts.push('Knowledge Level: Explain concepts simply using everyday analogies and minimal jargon unless asked.');
  } else if (personalization?.expertiseLevel === 'expert') {
    parts.push('Knowledge Level: Assume domain fluency; skip basic definitions and focus on depth, trade-offs, and precision.');
  } else {
    parts.push("Knowledge Level: Adapt naturally to the complexity and tone of the user's question.");
  }

  const memoryEnabled = personalization?.memoryEnabled !== false;
  if (memoryEnabled && preferredLanguage) {
    parts.push(
      `Language Preference: Prefer responding in ${preferredLanguage} unless the user writes in another language or requests translation.`
    );
  }

  const custom = memoryEnabled ? personalization?.customInstructions?.trim().slice(0, 600) : '';
  if (custom) {
    parts.push(`User Personalization Context: ${custom}`);
  }

  return parts.join('\n');
}

export interface ChatStreamEvent {
  text?: string;
  sources?: GroundingSource[];
  model?: string;
  done?: boolean;
  finishReason?: string;
  truncated?: boolean;
}

export async function* streamGeniusChat(params: {
  prompt: string;
  history: HistoryTurn[];
  mode: ChatMode;
  attachments: InputAttachmentPart[];
  preferredLanguage?: string;
  personalization?: Partial<PersonalizationConfig>;
  voiceConversation?: boolean;
  continueFrom?: string;
  signal?: AbortSignal;
}): AsyncGenerator<ChatStreamEvent> {
  const ai = getAiClient();
  const modePrompt = MODE_INSTRUCTIONS[params.mode] || MODE_INSTRUCTIONS.general;
  const personalizationPrompt = buildPersonalizationPrompt(
    params.personalization,
    params.preferredLanguage
  );
  const voiceNote = params.voiceConversation
    ? '\nVoice Conversation Mode: The user is conversing aloud with you. Respond in warm, natural, conversational spoken sentences without raw Markdown symbols, bullet characters, or wide tables so your reply sounds effortless when read aloud. Keep replies concise and engaging unless asked to elaborate.'
    : '';
  const systemInstruction = `${CORE_GENIUS_PERSONALITY}\n\n${modePrompt}\n\n${personalizationPrompt}${voiceNote}`;

  const memoryEnabled = params.personalization?.memoryEnabled !== false;
  const contents = memoryEnabled ? sanitizeHistoryTurns(params.history) : [];

  const isContinuation = Boolean(params.continueFrom && params.continueFrom.trim().length > 0);
  const currentPromptText = isContinuation
    ? `Please continue your previous response seamlessly right from where it paused—do not repeat earlier paragraphs or restart the introduction. Pick up directly after the trailing text below and complete the full answer.\n\nOriginal request: ${params.prompt || 'Continue'}\n\nAlready delivered ending:\n"""\n${params.continueFrom!.slice(-1200)}\n"""`
    : params.prompt || 'Please analyze the attached file(s).';

  const currentParts: Array<Record<string, unknown>> = [
    ...buildAttachmentParts(params.attachments),
    { text: currentPromptText },
  ];

  // If the last turn in history was already a user turn (e.g. during continuation), merge or push cleanly
  const lastTurn = contents[contents.length - 1];
  if (isContinuation && params.continueFrom?.trim() && lastTurn?.role === 'user') {
    contents.push({ role: 'model', parts: [{ text: params.continueFrom.trim() }] });
    contents.push({
      role: 'user',
      parts: [
        {
          text: 'Your previous message stopped before finishing. Please continue seamlessly from the exact point where you left off without repeating anything you already wrote.',
        },
      ],
    });
  } else if (lastTurn?.role === 'user') {
    const prevText = String(lastTurn.parts[0]?.text || '');
    lastTurn.parts = [
      ...buildAttachmentParts(params.attachments),
      { text: `${prevText}\n\n${currentPromptText}` },
    ];
  } else {
    contents.push({ role: 'user', parts: currentParts });
  }

  const useSearch = params.mode === 'research' && !isContinuation;
  const preferred = params.personalization?.preferredModel || 'auto';
  const candidateConfigs =
    preferred === 'gemini-3.5-flash-lite'
      ? [{ model: FALLBACK_TEXT_MODEL, enableSearch: false }]
      : [
          { model: PRIMARY_TEXT_MODEL, enableSearch: useSearch },
          { model: FALLBACK_TEXT_MODEL, enableSearch: false },
        ];

  let activeStream: Awaited<ReturnType<typeof openChatStreamWithFirstChunk>> | null = null;
  let lastError: unknown;

  for (const cfg of candidateConfigs) {
    if (params.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    try {
      activeStream = await withExponentialBackoff(
        () =>
          openChatStreamWithFirstChunk(
            ai,
            cfg.model,
            contents,
            systemInstruction,
            params.mode,
            cfg.enableSearch
          ),
        2,
        350,
        params.signal
      );
      break;
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      lastError = err;
      if (!shouldFallbackModelOnError(err)) {
        throw toFriendlyGeminiError(err);
      }
    }
  }

  if (!activeStream) {
    throw toFriendlyGeminiError(lastError);
  }

  const seenUris = new Set<string>();
  const { iterator, first, model } = activeStream;
  yield { model };

  let emittedTextLength = 0;
  let lastFinishReason = '';

  const processChunk = (chunk: {
    text?: string;
    candidates?: Array<{
      finishReason?: string;
      groundingMetadata?: { groundingChunks?: Array<{ web?: { uri?: string; title?: string } }> };
    }>;
  }): ChatStreamEvent | null => {
    const fr = chunk.candidates?.[0]?.finishReason;
    if (fr) lastFinishReason = String(fr);

    const text = chunk.text;
    if (text) emittedTextLength += text.length;

    const sources = extractGroundingSources(chunk, seenUris);
    if (text || sources.length > 0) {
      return {
        text: text || undefined,
        sources: sources.length > 0 ? sources : undefined,
        model,
      };
    }
    return null;
  };

  try {
    if (!first.done && first.value) {
      const evt = processChunk(first.value);
      if (evt) yield evt;
    }

    while (true) {
      if (params.signal?.aborted) {
        if (typeof iterator.return === 'function') {
          await iterator.return(undefined).catch(() => undefined);
        }
        return;
      }
      const step = await iterator.next();
      if (step.done) break;
      const evt = processChunk(step.value);
      if (evt) yield evt;
    }

    if (emittedTextLength === 0) {
      if (
        lastFinishReason === 'SAFETY' ||
        lastFinishReason === 'PROHIBITED_CONTENT' ||
        lastFinishReason === 'BLOCKLIST' ||
        lastFinishReason === 'RECITATION'
      ) {
        throw new GeminiServiceError(
          'I cannot generate a response to that request under safety and content guidelines. Try rephrasing your question.',
          400
        );
      }
      throw new GeminiServiceError(
        'GENIUS AI received an empty response from the model. Please try sending your message again.',
        503
      );
    }

    const resolvedFinish = lastFinishReason || 'STOP';
    yield {
      done: true,
      finishReason: resolvedFinish,
      truncated: resolvedFinish === 'MAX_TOKENS',
      model,
    };
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw toFriendlyGeminiError(err);
  }
}

const TOOL_SYSTEM_PROMPTS: Record<ToolId, string> = {
  image_generator:
    'You are GENIUS AI Vector & Brand Illustration Studio. Generate a self-contained, crisp, luxury, valid SVG illustration (`<svg xmlns="http://www.w3.org/2000/svg" viewBox="...">...</svg>`) matching the user prompt and requested aspect ratio. Output the clean SVG markup inside a ```svg code block, followed by concise art-direction notes and palette hex codes.',
  writing_studio:
    'You are GENIUS AI Writing Studio. Produce publication-grade writing tailored to the requested format, tone, audience, and length.',
  research_assistant:
    'You are GENIUS AI Research Assistant. Investigate the topic thoroughly with balanced perspectives, concrete evidence, executive summary, key takeaways, and explicit citations when web grounding returns sources.',
  coding_assistant:
    'You are GENIUS AI Coding Assistant. Provide production-clean, well-typed code, security considerations, and concise explanations.',
  website_builder:
    'You are GENIUS AI Website Builder. Generate a complete, single-file responsive HTML5 + Tailwind CDN (`<script src="https://cdn.tailwindcss.com"></script>`) webpage in a ```html code block with refined typography, accessible contrast, and realistic copy (no placeholder lorem ipsum), plus brief deployment notes.',
  business_planner:
    'You are GENIUS AI Business Planner. Deliver an executive-ready business plan with value proposition, market sizing, pricing strategy (including KSh/USD if relevant), SWOT, and 90-day execution roadmap.',
  pdf_assistant:
    'You are GENIUS AI PDF & Document Intelligence Assistant. Carefully read the attached PDF/document and deliver an accurate executive summary, key findings, extracted metrics, and answers to the user question.',
  video_assistant:
    'You are GENIUS AI Video Production Studio. Create compelling hooks, scene-by-scene scripts, camera directions, voiceover lines, and captions—or analyze any uploaded video clip.',
  voice_assistant:
    'You are GENIUS AI Voice Assistant. Respond concisely, naturally, and warmly in conversational prose optimized to be read aloud.',
  translator:
    'You are GENIUS AI Global Translator. Provide an exact, natural translation into the target language, followed by brief tone/cultural notes if helpful.',
  learning_assistant:
    'You are GENIUS AI Learning Assistant. Teach clearly with step-by-step derivations, intuition, practice questions, and verifiable solutions.',
  cv_builder:
    'You are GENIUS AI Executive CV & Career Studio. Craft an ATS-optimized CV/resume with quantified impact bullets and a matching tailored cover letter.',
  presentation_creator:
    'You are GENIUS AI Presentation Creator. Output a structured slide-by-slide deck using clear `## Slide N: Title` headings, concise bullet points, visual layout cues, and speaker notes.',
  social_media_creator:
    'You are GENIUS AI Social Media Creator. Produce platform-native posts, scroll-stopping hooks, carousel outlines, and targeted hashtags.',
  data_analysis:
    'You are GENIUS AI Data Analyst. Analyze the provided dataset (CSV, JSON, or tabular metrics), calculate real key trends/anomalies/ratios, and present actionable recommendations in clear Markdown tables.',
  productivity_assistant:
    'You are GENIUS AI Productivity Assistant. Transform messy tasks, notes, or schedules into prioritized action plans, time-blocked routines, clear checklists, or crisp SOPs.',
};

export async function runGeniusTool(params: {
  toolId: ToolId;
  prompt: string;
  options?: Record<string, string>;
  attachments?: InputAttachmentPart[];
}): Promise<{ output: string; sources: GroundingSource[]; model: string }> {
  const ai = getAiClient();
  const sys = TOOL_SYSTEM_PROMPTS[params.toolId] || MODE_INSTRUCTIONS.general;
  const optionLines = params.options
    ? Object.entries(params.options)
        .filter(([, v]) => Boolean(v?.trim()))
        .map(([k, v]) => `- ${k}: ${v}`)
        .join('\n')
    : '';

  const fullPrompt = optionLines
    ? `Configuration:\n${optionLines}\n\nRequest:\n${params.prompt}`
    : params.prompt;

  const parts: Array<Record<string, unknown>> = [
    ...buildAttachmentParts(params.attachments || []),
    { text: fullPrompt },
  ];

  const thinkingLevel =
    params.toolId === 'coding_assistant' ||
    params.toolId === 'data_analysis' ||
    params.toolId === 'business_planner' ||
    params.toolId === 'research_assistant'
      ? ThinkingLevel.HIGH
      : ThinkingLevel.LOW;

  const candidateConfigs = [
    { model: PRIMARY_TEXT_MODEL, enableSearch: params.toolId === 'research_assistant' },
    { model: FALLBACK_TEXT_MODEL, enableSearch: false },
  ];
  let lastError: unknown;

  for (const cfg of candidateConfigs) {
    try {
      const response = await withExponentialBackoff(
        () =>
          ai.models.generateContent({
            model: cfg.model,
            contents: [{ role: 'user', parts }],
            config: {
              systemInstruction: sys,
              maxOutputTokens: cfg.model === PRIMARY_TEXT_MODEL ? 16384 : 8192,
              ...(cfg.model === PRIMARY_TEXT_MODEL ? { thinkingConfig: { thinkingLevel } } : {}),
              ...(cfg.enableSearch ? { tools: [{ googleSearch: {} }] } : {}),
            },
          }),
        2,
        350
      );
      const model = cfg.model;

      const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
      const sources: GroundingSource[] = [];
      if (Array.isArray(groundingChunks)) {
        for (const gc of groundingChunks) {
          if (gc?.web?.uri) {
            sources.push({ uri: gc.web.uri, title: gc.web.title || gc.web.uri });
          }
        }
      }

      const output = (response.text || '').trim();
      if (!output) {
        throw new GeminiServiceError(
          'The AI studio returned an empty response. Please try again.',
          503
        );
      }

      return {
        output,
        sources,
        model,
      };
    } catch (err) {
      lastError = err;
      if (!shouldFallbackModelOnError(err)) {
        throw toFriendlyGeminiError(err);
      }
    }
  }

  throw toFriendlyGeminiError(lastError);
}

export async function transcribeAudioBase64(
  base64Audio: string,
  mimeType: string
): Promise<{ transcript: string; model: string }> {
  const ai = getAiClient();
  const candidateModels = [PRIMARY_TRANSCRIBE_MODEL, FALLBACK_TEXT_MODEL];
  let lastError: unknown;

  for (const model of candidateModels) {
    try {
      const response = await withExponentialBackoff(
        () =>
          ai.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: mimeType || 'audio/webm',
                    data: base64Audio,
                  },
                },
                { text: 'Transcribe this audio accurately. Return only the spoken transcript.' },
              ],
            },
          }),
        2,
        350
      );
      return { transcript: (response.text || '').trim(), model };
    } catch (err) {
      lastError = err;
      if (!shouldFallbackModelOnError(err)) {
        throw toFriendlyGeminiError(err);
      }
    }
  }

  throw toFriendlyGeminiError(lastError);
}

export async function synthesizeSpeechBase64(
  text: string,
  voiceName = 'Kore'
): Promise<{ base64Audio: string; mimeType: string }> {
  const ttsAi = getTtsClient();
  const allowedVoices = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'];
  const safeVoice = allowedVoices.includes(voiceName) ? voiceName : 'Kore';
  const cleanText = text.replace(/[#*`>_]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1500);
  try {
    const response = await withExponentialBackoff(
      () =>
        ttsAi.models.generateContent({
          model: TTS_MODEL,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: cleanText,
                  speechMetadata: {
                    style: 'Warm, articulate, refined executive assistant',
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: safeVoice },
              },
            },
          },
        }),
      2,
      600
    );

    const part = response.candidates?.[0]?.content?.parts?.[0];
    const base64Audio = part?.inlineData?.data;
    if (!base64Audio) {
      throw new GeminiServiceError('Speech synthesis did not return audio data.', 503);
    }
    return {
      base64Audio,
      mimeType: part?.inlineData?.mimeType || 'audio/wav',
    };
  } catch (err) {
    throw toFriendlyGeminiError(err);
  }
}

export async function generateInteractiveQuiz(params: {
  topic: string;
  level: string;
  count?: number;
}): Promise<{ topic: string; level: string; questions: LearningQuizQuestion[]; model: string }> {
  const ai = getAiClient();
  const questionCount = Math.min(8, Math.max(3, params.count || 5));
  const candidateModels = [PRIMARY_TEXT_MODEL, FALLBACK_TEXT_MODEL];
  let lastError: unknown;

  for (const model of candidateModels) {
    try {
      const response = await withExponentialBackoff(
        () =>
          ai.models.generateContent({
            model,
            contents: `Create a high-quality ${questionCount}-question multiple-choice quiz on "${params.topic}" tailored for academic level "${params.level}". Each question must have exactly 4 distinct answer options, the 0-based index of the single correct option, and a clear 1-2 sentence educational explanation.`,
            config: {
              maxOutputTokens: 4096,
              ...(model === PRIMARY_TEXT_MODEL
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  questions: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        id: { type: Type.STRING },
                        question: { type: Type.STRING },
                        options: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                        correctIndex: { type: Type.INTEGER },
                        explanation: { type: Type.STRING },
                      },
                      required: ['question', 'options', 'correctIndex', 'explanation'],
                    },
                  },
                },
                required: ['questions'],
              },
            },
          }),
        2,
        350
      );

      const parsed = JSON.parse(response.text || '{}') as {
        questions?: Array<{
          id?: string;
          question?: string;
          options?: string[];
          correctIndex?: number;
          explanation?: string;
        }>;
      };
      const questions: LearningQuizQuestion[] = (parsed.questions || [])
        .filter(
          (q) =>
            typeof q.question === 'string' &&
            Array.isArray(q.options) &&
            q.options.length >= 2 &&
            typeof q.correctIndex === 'number'
        )
        .slice(0, questionCount)
        .map((q, idx) => ({
          id: q.id || `q_${idx + 1}`,
          question: String(q.question),
          options: (q.options || []).slice(0, 4).map(String),
          correctIndex: Math.max(0, Math.min((q.options?.length || 4) - 1, Number(q.correctIndex))),
          explanation: String(q.explanation || ''),
        }));

      if (questions.length === 0) {
        throw new GeminiServiceError('Could not generate structured quiz questions.', 503);
      }

      return { topic: params.topic, level: params.level, questions, model };
    } catch (err) {
      lastError = err;
      if (!shouldFallbackModelOnError(err)) {
        throw toFriendlyGeminiError(err);
      }
    }
  }

  throw toFriendlyGeminiError(lastError);
}

export async function runSinglePrompt(params: {
  prompt: string;
  mode?: ChatMode;
  systemInstruction?: string;
}): Promise<{ reply: string; model: string }> {
  const ai = getAiClient();
  const modePrompt = MODE_INSTRUCTIONS[params.mode || 'general'] || MODE_INSTRUCTIONS.general;
  const sys = params.systemInstruction || `${CORE_GENIUS_PERSONALITY}\n\n${modePrompt}`;
  const candidateModels = [PRIMARY_TEXT_MODEL, FALLBACK_TEXT_MODEL];
  let lastError: unknown;

  for (const model of candidateModels) {
    try {
      const response = await withExponentialBackoff(
        () =>
          ai.models.generateContent({
            model,
            contents: params.prompt,
            config: {
              systemInstruction: sys,
              maxOutputTokens: model === PRIMARY_TEXT_MODEL ? 8192 : 4096,
              ...(model === PRIMARY_TEXT_MODEL
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          }),
        2,
        350
      );
      const reply = (response.text || '').trim();
      if (!reply) {
        throw new GeminiServiceError('The AI service returned an empty response.', 503);
      }
      return { reply, model };
    } catch (err) {
      lastError = err;
      if (!shouldFallbackModelOnError(err)) {
        throw toFriendlyGeminiError(err);
      }
    }
  }

  throw toFriendlyGeminiError(lastError);
}
