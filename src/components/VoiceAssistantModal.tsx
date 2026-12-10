import {
  AlertCircle,
  AudioLines,
  Keyboard,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  Send,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { apiFetch, streamChatRequest } from '../lib/api.ts';
import type {
  ChatMessage,
  Conversation,
  PersonalizationConfig,
  VoicePersona,
} from '../types/genius.ts';

interface VoiceOption {
  id: VoicePersona;
  label: string;
  tone: string;
}

const DEFAULT_VOICES: VoiceOption[] = [
  { id: 'Kore', label: 'Kore', tone: 'Warm, articulate, poised companion' },
  { id: 'Zephyr', label: 'Zephyr', tone: 'Bright, crisp, clear conversationalist' },
  { id: 'Puck', label: 'Puck', tone: 'Lively, upbeat, approachable helper' },
  { id: 'Charon', label: 'Charon', tone: 'Calm, thoughtful, executive baritone' },
  { id: 'Fenrir', label: 'Fenrir', tone: 'Deep, confident, authoritative voice' },
];

type VoicePhase = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'paused';

interface VoiceAssistantModalProps {
  open: boolean;
  onClose: () => void;
  conversation: Conversation;
  personalization: PersonalizationConfig;
  isSignedIn: boolean;
  onUpdateConversation: (conv: Conversation) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function VoiceAssistantModal({
  open,
  onClose,
  conversation,
  personalization,
  isSignedIn,
  onUpdateConversation,
  onNotify,
}: VoiceAssistantModalProps) {
  const [voices, setVoices] = useState<VoiceOption[]>(DEFAULT_VOICES);
  const [voiceName, setVoiceName] = useState<VoicePersona>('Kore');
  const [speed, setSpeed] = useState<number>(1.0);
  const [muted, setMuted] = useState(false);
  const [showTyping, setShowTyping] = useState(false);
  const [typedText, setTypedText] = useState('');
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [micPermission, setMicPermission] = useState<'unknown' | 'granted' | 'denied' | 'unsupported'>('unknown');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [inputLevel, setInputLevel] = useState(0);
  const [autoSendSilence, setAutoSendSilence] = useState(true);
  const [sessionActive, setSessionActive] = useState(false);

  const conversationRef = useRef(conversation);
  conversationRef.current = conversation;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const voiceRef = useRef(voiceName);
  voiceRef.current = voiceName;
  const sessionActiveRef = useRef(sessionActive);
  sessionActiveRef.current = sessionActive;

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setVoiceError(null);
    apiFetch<{ voices?: VoiceOption[] }>('/api/gemini/models')
      .then((res) => {
        if (Array.isArray(res.voices) && res.voices.length > 0) {
          setVoices(res.voices);
        }
      })
      .catch(() => undefined);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopAll();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.messages.length, phase]);

  useEffect(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.playbackRate = speed;
    }
  }, [speed]);

  useEffect(() => {
    if (activeAudioRef.current) {
      activeAudioRef.current.muted = muted;
    }
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [muted]);

  const cleanupHardware = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop race
      }
    }
    recorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setInputLevel(0);
  };

  const stopAll = () => {
    setSessionActive(false);
    sessionActiveRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    cleanupHardware();
    setPhase('idle');
  };

  useEffect(() => {
    if (!open) {
      stopAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const speakResponse = async (replyText: string) => {
    if (!replyText.trim()) {
      setPhase('idle');
      return;
    }
    if (mutedRef.current) {
      setPhase('idle');
      return;
    }
    setPhase('speaking');
    try {
      const tts = await apiFetch<{ base64Audio: string; mimeType: string }>('/api/gemini/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: replyText,
          voiceName: voiceRef.current,
        }),
      });
      const audio = new Audio(`data:${tts.mimeType};base64,${tts.base64Audio}`);
      audio.playbackRate = speedRef.current;
      audio.muted = mutedRef.current;
      activeAudioRef.current = audio;

      audio.onended = () => {
        activeAudioRef.current = null;
        if (sessionActiveRef.current) {
          startListeningTurn();
        } else {
          setPhase('idle');
        }
      };
      audio.onerror = () => {
        activeAudioRef.current = null;
        setVoiceError('Audio playback could not start in this browser.');
        setPhase('idle');
      };
      await audio.play();
    } catch (err) {
      activeAudioRef.current = null;
      // Fallback gracefully to browser Web Speech if Gemini TTS hits demand limits
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(replyText.slice(0, 1200));
          utterance.rate = speedRef.current;
          utterance.onend = () => {
            if (sessionActiveRef.current) {
              startListeningTurn();
            } else {
              setPhase('idle');
            }
          };
          utterance.onerror = () => setPhase('idle');
          window.speechSynthesis.speak(utterance);
          return;
        } catch {
          // Fall through to honest error display
        }
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Voice playback is currently unavailable. Written transcript is shown above.';
      setVoiceError(msg);
      setPhase('idle');
    }
  };

  const runAssistantTurn = async (userText: string) => {
    const clean = userText.trim();
    if (!clean) {
      setPhase('idle');
      return;
    }

    const baseConv = conversationRef.current;
    const priorMessages = baseConv.messages;
    const userMsg: ChatMessage = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      content: clean,
      mode: baseConv.mode,
      createdAt: new Date().toISOString(),
    };
    const assistantMsgId = `msg_${Date.now()}_a`;
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      mode: baseConv.mode,
      createdAt: new Date().toISOString(),
    };

    const nextTitle =
      priorMessages.length === 0
        ? clean.slice(0, 56) + (clean.length > 56 ? '...' : '')
        : baseConv.title;

    let workingConv: Conversation = {
      ...baseConv,
      title: nextTitle,
      messages: [...priorMessages, userMsg, assistantMsg],
      updatedAt: new Date().toISOString(),
    };
    onUpdateConversation(workingConv);

    setPhase('thinking');
    setVoiceError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    let accText = '';
    let resolvedModel = '';
    try {
      await streamChatRequest(
        {
          conversationId: workingConv.id,
          prompt: clean,
          mode: workingConv.mode,
          history: priorMessages.map((m) => ({ role: m.role, content: m.content })),
          personalization,
          voiceConversation: true,
        },
        (chunk) => {
          if (chunk.text) accText += chunk.text;
          if (chunk.model) resolvedModel = chunk.model;
          workingConv = {
            ...workingConv,
            messages: workingConv.messages.map((m) =>
              m.id === assistantMsgId
                ? { ...m, content: accText, modelUsed: resolvedModel || m.modelUsed }
                : m
            ),
            updatedAt: new Date().toISOString(),
          };
          onUpdateConversation(workingConv);
        },
        controller.signal
      );

      if (isSignedIn) {
        await apiFetch('/api/conversations', {
          method: 'POST',
          body: JSON.stringify(workingConv),
        }).catch(() => undefined);
      }

      if (accText.trim()) {
        await speakResponse(accText);
      } else {
        setPhase('idle');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Unable to reach GENIUS AI.';
        setVoiceError(msg);
        workingConv = {
          ...workingConv,
          messages: workingConv.messages.map((m) =>
            m.id === assistantMsgId ? { ...m, content: accText || msg } : m
          ),
        };
        onUpdateConversation(workingConv);
        setPhase('idle');
      }
    } finally {
      abortRef.current = null;
    }
  };

  const startListeningTurn = async () => {
    setVoiceError(null);

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicPermission('unsupported');
      setVoiceError(
        'Microphone capture is not supported in this browser. Switch to typing below to converse with GENIUS AI.'
      );
      setShowTyping(true);
      setSessionActive(false);
      return;
    }

    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setMicPermission('granted');
      mediaStreamRef.current = stream;

      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      let cancelledByUser = false;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        cleanupHardware();
        if (cancelledByUser || blob.size < 350) {
          if (!sessionActiveRef.current) setPhase('idle');
          return;
        }
        setPhase('transcribing');
        try {
          const reader = new FileReader();
          const base64 = await new Promise<string>((resolve, reject) => {
            reader.onload = () => {
              const res = String(reader.result || '');
              resolve(res.includes(',') ? res.split(',')[1] : res);
            };
            reader.onerror = () => reject(new Error('Could not process audio capture.'));
            reader.readAsDataURL(blob);
          });
          const tr = await apiFetch<{ transcript: string }>('/api/gemini/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              base64Audio: base64,
              mimeType: blob.type || 'audio/webm',
            }),
          });
          const spoken = tr.transcript?.trim();
          if (!spoken) {
            setVoiceError("I didn't catch any words clearly—tap Speak again or switch to typing.");
            setPhase('idle');
            return;
          }
          await runAssistantTurn(spoken);
        } catch (err) {
          setVoiceError(
            err instanceof Error ? err.message : 'Speech transcription is currently unavailable.'
          );
          setPhase('idle');
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setPhase('listening');
      setSessionActive(true);
      sessionActiveRef.current = true;

      const AudioContextCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        const ctx = new AudioContextCtor();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        let heardSpeech = false;
        let lastSoundAt = performance.now();
        const startedAt = performance.now();

        const tick = () => {
          if (!recorderRef.current || recorderRef.current.state !== 'recording') return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / data.length);
          setInputLevel(Math.min(1, rms * 6));

          const now = performance.now();
          if (rms > 0.03) {
            heardSpeech = true;
            lastSoundAt = now;
          }
          if (autoSendSilence && heardSpeech && now - lastSoundAt > 1650) {
            recorder.stop();
            return;
          }
          if (now - startedAt > 45000) {
            if (!heardSpeech) cancelledByUser = true;
            recorder.stop();
            return;
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }
    } catch {
      setMicPermission('denied');
      setSessionActive(false);
      sessionActiveRef.current = false;
      setPhase('idle');
      setVoiceError(
        'Microphone permission was denied. Enable microphone access in your browser settings, or tap Type Instead below.'
      );
      setShowTyping(true);
    }
  };

  const handleFinishListening = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const handleTogglePauseSpeech = () => {
    const audio = activeAudioRef.current;
    if (!audio) return;
    if (audio.paused) {
      audio.play().catch(() => undefined);
      setPhase('speaking');
    } else {
      audio.pause();
      setPhase('paused');
    }
  };

  const handleSendTyped = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedText.trim() || phase === 'thinking' || phase === 'transcribing') return;
    const text = typedText;
    setTypedText('');
    await runAssistantTurn(text);
  };

  const orbScale = phase === 'listening' ? 1 + inputLevel * 0.24 : phase === 'speaking' ? 1.08 : 1;

  const statusText =
    phase === 'listening'
      ? 'Listening — speak naturally...'
      : phase === 'transcribing'
        ? 'Transcribing your voice...'
        : phase === 'thinking'
          ? 'Thinking through your request...'
          : phase === 'speaking'
            ? 'Speaking with GENIUS AI...'
            : phase === 'paused'
              ? 'Speech paused'
              : "Speak your mind. Let's explore together.";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="GENIUS AI Voice Assistant"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#211B1B]/75 p-3 backdrop-blur-md sm:p-6"
    >
      <div className="surface-porcelain flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DFD2C1] px-5 py-4 sm:px-6 dark:border-[#42352F]">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[#D8B77C]/35 bg-[#F3E9DC] text-[#805D68] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#E8CEA0]">
              <AudioLines className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                GENIUS AI Voice Assistant
              </h2>
              <p className="text-xs text-[#42352F] dark:text-[#D9CCBE]">
                Speak your mind. Let&apos;s explore together.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopAll();
              onClose();
            }}
            aria-label="Close Voice Assistant"
            className="rounded-xl p-2 text-[#42352F] transition hover:bg-[#F3E9DC] dark:text-[#D9CCBE] dark:hover:bg-[#211B1B]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Voice Controls Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFD2C1] bg-[#F3E9DC] px-5 py-2.5 text-xs dark:border-[#42352F] dark:bg-[#211B1B]">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[#42352F] dark:text-[#D9CCBE]">
              <span>Voice:</span>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value as VoicePersona)}
                className="rounded-lg border border-[#DFD2C1] bg-[#FFFDF9] px-2 py-1 text-xs font-medium text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
              >
                {voices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label} — {v.tone}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[#42352F] dark:text-[#D9CCBE]">
              <span>Speed:</span>
              <select
                value={String(speed)}
                onChange={(e) => setSpeed(Number(e.target.value))}
                className="rounded-lg border border-[#DFD2C1] bg-[#FFFDF9] px-2 py-1 text-xs font-medium text-[#211B1B] tabular-nums focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
              >
                <option value="0.85">0.85x</option>
                <option value="1">1.0x</option>
                <option value="1.15">1.15x</option>
                <option value="1.3">1.3x</option>
              </select>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1.5 text-[#42352F] dark:text-[#D9CCBE]">
              <input
                type="checkbox"
                checked={autoSendSilence}
                onChange={(e) => setAutoSendSilence(e.target.checked)}
                className="accent-[#D8B77C]"
              />
              <span>Auto-send pause</span>
            </label>

            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                muted
                  ? 'border-[#805D68] bg-[#805D68]/20 text-[#805D68] dark:text-[#E5C9D2]'
                  : 'border-[#DFD2C1] bg-[#FFFDF9] text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]'
              }`}
            >
              {muted ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-[#846128] dark:text-[#D8B77C]" />
              )}
              <span>{muted ? 'Muted' : 'Audio On'}</span>
            </button>
          </div>
        </div>

        {/* Center Orb + Live Transcript */}
        <div className="flex flex-1 flex-col overflow-hidden p-5 sm:p-6">
          {/* Animated Voice Orb */}
          <div className="flex flex-col items-center py-3">
            <div className="relative flex h-28 w-28 items-center justify-center">
              <div
                style={{ transform: `scale(${orbScale})` }}
                className={`absolute inset-0 rounded-full transition-transform duration-150 ${
                  phase === 'listening'
                    ? 'bg-[#D8B77C]/30 ring-4 ring-[#D8B77C]/45'
                    : phase === 'speaking'
                      ? 'bg-[#805D68]/25 ring-4 ring-[#D8B77C]/40'
                      : 'bg-[#F3E9DC] dark:bg-[#211B1B]'
                }`}
              />
              <button
                type="button"
                onClick={() => {
                  if (phase === 'listening') handleFinishListening();
                  else if (phase === 'idle') startListeningTurn();
                  else if (phase === 'speaking' || phase === 'paused') handleTogglePauseSpeech();
                }}
                aria-label={
                  phase === 'listening'
                    ? 'Send voice message'
                    : phase === 'speaking' || phase === 'paused'
                      ? 'Pause or resume speech'
                      : 'Start speaking'
                }
                className={`relative z-10 flex h-20 w-20 items-center justify-center rounded-full shadow-lg transition ${
                  phase === 'listening'
                    ? 'bg-[#805D68] text-[#FFFDF9]'
                    : 'btn-champagne'
                }`}
              >
                {phase === 'transcribing' || phase === 'thinking' ? (
                  <Loader2 className="h-8 w-8 animate-spin" />
                ) : phase === 'listening' ? (
                  <Mic className="h-8 w-8" />
                ) : phase === 'speaking' ? (
                  <Pause className="h-7 w-7" />
                ) : phase === 'paused' ? (
                  <Play className="h-7 w-7" />
                ) : (
                  <Mic className="h-7 w-7" />
                )}
              </button>
            </div>

            <p aria-live="polite" className="mt-3 text-sm font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
              {statusText}
            </p>
            {micPermission === 'unknown' && (
              <p className="mt-0.5 text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                Tap Start Voice Conversation to grant microphone access.
              </p>
            )}
          </div>

          {voiceError && (
            <div className="surface-blush mb-3 flex items-start gap-2.5 rounded-2xl border p-3 text-xs">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{voiceError}</span>
            </div>
          )}

          {/* Live Transcribed Conversation (Open Layout) */}
          <div className="flex-1 space-y-3 overflow-y-auto rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 dark:border-[#42352F] dark:bg-[#211B1B]">
            {conversation.messages.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#705D54] dark:text-[#A99B8F]">
                Your spoken conversation and GENIUS AI responses will appear here in real time.
              </p>
            ) : (
              conversation.messages.slice(-12).map((m) => (
                <div
                  key={m.id}
                  className={`flex flex-col text-xs leading-relaxed ${
                    m.role === 'user' ? 'items-end text-right' : 'items-start text-left'
                  }`}
                >
                  <span className="mb-0.5 text-[10px] font-semibold text-[#846128] dark:text-[#E8CEA0]">
                    {m.role === 'user' ? 'You' : 'GENIUS AI'}
                  </span>
                  <p className="max-w-[88%] whitespace-pre-wrap text-[#211B1B] dark:text-[#F3E9DC]">
                    {m.content || '...'}
                  </p>
                </div>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>

          {/* Optional Typing Switch */}
          {showTyping && (
            <form onSubmit={handleSendTyped} className="mt-3 flex items-center gap-2">
              <input
                spellCheck={true}
                autoCorrect="on"
                autoCapitalize="sentences"
                enterKeyHint="send"
                value={typedText}
                onChange={(e) => setTypedText(e.target.value)}
                placeholder="Type a message to hear GENIUS AI reply..."
                className="flex-1 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2.5 text-xs text-[#211B1B] placeholder:text-[#705D54] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC] dark:placeholder:text-[#A99B8F]"
              />
              <button
                type="submit"
                disabled={!typedText.trim() || phase === 'thinking'}
                className="btn-obsidian inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send</span>
              </button>
            </form>
          )}
        </div>

        {/* Bottom Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DFD2C1] bg-[#F3E9DC] px-5 py-3.5 dark:border-[#42352F] dark:bg-[#211B1B]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTyping((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs font-semibold text-[#211B1B] transition hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
            >
              <Keyboard className="h-3.5 w-3.5 text-[#846128] dark:text-[#D8B77C]" />
              <span>{showTyping ? 'Hide Keyboard' : 'Type Instead'}</span>
            </button>

            {(phase === 'speaking' || phase === 'paused') && (
              <>
                <button
                  type="button"
                  onClick={handleTogglePauseSpeech}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs font-semibold text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                >
                  {phase === 'paused' ? (
                    <>
                      <Play className="h-3.5 w-3.5 text-[#846128] dark:text-[#D8B77C]" />
                      <span>Resume</span>
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5 text-[#846128] dark:text-[#D8B77C]" />
                      <span>Pause</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => startListeningTurn()}
                  className="btn-champagne inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold"
                >
                  <Mic className="h-3.5 w-3.5" />
                  <span>Interrupt &amp; Speak</span>
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {phase === 'listening' ? (
              <>
                <button
                  type="button"
                  onClick={handleFinishListening}
                  className="btn-champagne inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send Voice Turn</span>
                </button>
                <button
                  type="button"
                  onClick={stopAll}
                  className="surface-blush inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  <span>Stop</span>
                </button>
              </>
            ) : sessionActive || phase !== 'idle' ? (
              <button
                type="button"
                onClick={stopAll}
                className="surface-blush inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold"
              >
                <MicOff className="h-3.5 w-3.5" />
                <span>End Voice Conversation</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  startListeningTurn();
                  onNotify('Listening for your voice...');
                }}
                className="btn-champagne inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
              >
                <Mic className="h-3.5 w-3.5" />
                <span>Start Voice Conversation</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
