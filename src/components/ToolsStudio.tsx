import {
  AudioLines,
  BarChart3,
  BookmarkPlus,
  BookOpen,
  Briefcase,
  Check,
  CheckCircle2,
  CheckSquare,
  Code2,
  Compass,
  Copy,
  Download,
  FileText,
  Globe,
  GraduationCap,
  Languages,
  Layout,
  Loader2,
  Mic,
  MicOff,
  Palette,
  PenTool,
  Presentation,
  Share2,
  Sparkles,
  Upload,
  Video,
  Volume2,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch, fileToBase64, formatBytes } from '../lib/api.ts';
import type {
  GroundingSource,
  LearningQuizQuestion,
  PendingAttachment,
  ToolId,
  UserProfile,
} from '../types/genius.ts';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';

interface ToolMeta {
  id: ToolId;
  name: string;
  category: string;
  desc: string;
  icon: typeof Palette;
  placeholder: string;
  acceptsFile?: string;
  fields: Array<{
    key: string;
    label: string;
    type: 'select' | 'text';
    options?: string[];
    defaultValue: string;
  }>;
}

const TOOLS: ToolMeta[] = [
  {
    id: 'image_generator',
    name: 'AI Image Generator',
    category: 'Creative Studio',
    desc: 'Generate crisp luxury SVG vector illustrations & brand artwork immediately.',
    icon: Palette,
    placeholder:
      'Describe the illustration, logo mark, poster graphic, or emblem you want created...',
    fields: [
      {
        key: 'style',
        label: 'Art Direction',
        type: 'select',
        options: ['Luxury Minimalist', 'Editorial Line Art', 'Geometric Emblem', 'Botanical Gold'],
        defaultValue: 'Luxury Minimalist',
      },
      {
        key: 'aspectRatio',
        label: 'Aspect Ratio',
        type: 'select',
        options: ['1:1 (Square)', '16:9 (Landscape)', '4:3 (Card)', '3:4 (Portrait)'],
        defaultValue: '1:1 (Square)',
      },
    ],
  },
  {
    id: 'writing_studio',
    name: 'Writing Studio',
    category: 'Editorial',
    desc: 'Craft essays, executive memos, speeches, emails, and editorial articles.',
    icon: PenTool,
    placeholder: 'What would you like to write? Share your topic, key points, or draft...',
    fields: [
      {
        key: 'format',
        label: 'Format',
        type: 'select',
        options: ['Executive Article', 'Formal Email', 'Keynote Speech', 'Essay', 'Product Copy'],
        defaultValue: 'Executive Article',
      },
      {
        key: 'tone',
        label: 'Tone',
        type: 'select',
        options: ['Refined & Authoritative', 'Warm & Persuasive', 'Academic', 'Concise'],
        defaultValue: 'Refined & Authoritative',
      },
    ],
  },
  {
    id: 'research_assistant',
    name: 'AI Research Assistant',
    category: 'Discovery',
    desc: 'Discover more. Understand better — structured briefs with web citations.',
    icon: Compass,
    placeholder: 'What topic, trend, policy, or market would you like GENIUS AI to research?',
    fields: [
      {
        key: 'scope',
        label: 'Research Scope',
        type: 'select',
        options: ['Executive Brief', 'Comparative Analysis', 'Literature & Evidence Review', 'Market & Policy Scan'],
        defaultValue: 'Executive Brief',
      },
      {
        key: 'region',
        label: 'Focus Region',
        type: 'select',
        options: ['Global', 'Kenya & East Africa', 'Africa-Wide', 'North America / Europe'],
        defaultValue: 'Global',
      },
    ],
  },
  {
    id: 'coding_assistant',
    name: 'Coding Assistant',
    category: 'Engineering',
    desc: 'Build features, debug errors, refactor architecture, and review security.',
    icon: Code2,
    placeholder: 'Paste your code, error stack trace, or describe the software module to build...',
    fields: [
      {
        key: 'language',
        label: 'Language / Stack',
        type: 'select',
        options: ['TypeScript / React', 'Python', 'Node.js / Express', 'SQL / PostgreSQL', 'Go'],
        defaultValue: 'TypeScript / React',
      },
      {
        key: 'task',
        label: 'Task',
        type: 'select',
        options: ['Build Implementation', 'Debug & Fix', 'Refactor & Clean', 'Security Review'],
        defaultValue: 'Build Implementation',
      },
    ],
  },
  {
    id: 'website_builder',
    name: 'Website Builder',
    category: 'Engineering',
    desc: 'Generate responsive single-page HTML & Tailwind sites with instant live preview.',
    icon: Layout,
    placeholder:
      'Describe the business, brand colors, sections (Hero, Services, Pricing, Contact), and goals...',
    fields: [
      {
        key: 'aesthetic',
        label: 'Design Direction',
        type: 'select',
        options: ['Midnight Espresso & Gold', 'Pearl & Champagne Luxury', 'Modern SaaS', 'Architectural Editorial'],
        defaultValue: 'Midnight Espresso & Gold',
      },
      {
        key: 'goal',
        label: 'Primary Goal',
        type: 'select',
        options: ['Product Launch', 'Agency Portfolio', 'Local Business / Booking', 'Event Showcase'],
        defaultValue: 'Product Launch',
      },
    ],
  },
  {
    id: 'business_planner',
    name: 'Business Planner',
    category: 'Strategy',
    desc: 'Develop full business plans, Kenyan & global pricing models, and 90-day roadmaps.',
    icon: Briefcase,
    placeholder:
      'Describe your venture, target customers, starting budget (e.g. KSh or USD), and goals...',
    fields: [
      {
        key: 'market',
        label: 'Primary Market',
        type: 'select',
        options: ['Kenya & East Africa', 'Pan-African', 'Global / Remote', 'North America / Europe'],
        defaultValue: 'Kenya & East Africa',
      },
      {
        key: 'stage',
        label: 'Stage',
        type: 'select',
        options: ['Idea / Launch', 'Early Revenue', 'Scaling SME', 'Enterprise Expansion'],
        defaultValue: 'Idea / Launch',
      },
    ],
  },
  {
    id: 'pdf_assistant',
    name: 'PDF Assistant',
    category: 'Documents',
    desc: 'Upload any PDF contract, textbook, or report to summarize, extract, and query.',
    icon: FileText,
    placeholder:
      'Ask a question about your uploaded PDF (e.g. "Summarize key obligations and risks")...',
    acceptsFile: 'application/pdf,.pdf,.txt,.md',
    fields: [
      {
        key: 'focus',
        label: 'Analysis Focus',
        type: 'select',
        options: ['Executive Summary', 'Action Items & Risks', 'Key Data Extraction', 'Study Notes'],
        defaultValue: 'Executive Summary',
      },
    ],
  },
  {
    id: 'video_assistant',
    name: 'Video Assistant',
    category: 'Media Studio',
    desc: 'Write scene-by-scene scripts, hooks & storyboards, or analyze an uploaded video clip.',
    icon: Video,
    placeholder:
      'Describe your video topic, duration, or attach a short video clip for review...',
    acceptsFile: 'video/*',
    fields: [
      {
        key: 'format',
        label: 'Video Format',
        type: 'select',
        options: ['YouTube Documentary', 'TikTok / Reels Short', 'Product Explainer', 'Corporate Pitch'],
        defaultValue: 'TikTok / Reels Short',
      },
      {
        key: 'duration',
        label: 'Target Duration',
        type: 'select',
        options: ['30–60 seconds', '2–3 minutes', '5–10 minutes'],
        defaultValue: '30–60 seconds',
      },
    ],
  },
  {
    id: 'voice_assistant',
    name: 'Voice Assistant',
    category: 'Media Studio',
    desc: 'Speak naturally, transcribe with Gemini, and hear spoken WAV responses back.',
    icon: Mic,
    placeholder:
      'Record your voice above or type a message to hear GENIUS AI respond aloud...',
    fields: [
      {
        key: 'voiceName',
        label: 'Voice Persona',
        type: 'select',
        options: ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'],
        defaultValue: 'Kore',
      },
    ],
  },
  {
    id: 'translator',
    name: 'Translator',
    category: 'Global Languages',
    desc: 'Translate with cultural precision across Swahili, English, French, Arabic, and more.',
    icon: Languages,
    placeholder: 'Paste text to translate...',
    fields: [
      {
        key: 'targetLanguage',
        label: 'Target Language',
        type: 'select',
        options: [
          'Kiswahili',
          'English',
          'Sheng (Kenyan Urban)',
          'French',
          'Spanish',
          'Arabic',
          'German',
          'Mandarin Chinese',
          'Portuguese',
        ],
        defaultValue: 'Kiswahili',
      },
      {
        key: 'register',
        label: 'Register',
        type: 'select',
        options: ['Natural & Everyday', 'Formal Business', 'Academic / Legal', 'Creative'],
        defaultValue: 'Natural & Everyday',
      },
    ],
  },
  {
    id: 'learning_assistant',
    name: 'Learning Assistant',
    category: 'Education',
    desc: 'Master STEM, mathematics, humanities, and exam prep with step-by-step tutoring.',
    icon: GraduationCap,
    placeholder:
      'Paste a homework problem, topic, or exam question you want to master...',
    fields: [
      {
        key: 'level',
        label: 'Academic Level',
        type: 'select',
        options: ['Primary / CBC', 'High School / KCSE', 'University / College', 'Professional Cert'],
        defaultValue: 'University / College',
      },
      {
        key: 'approach',
        label: 'Study Mode',
        type: 'select',
        options: ['Step-by-Step Guide', 'Practice Quiz (5 Qs)', 'Concept Intuition', 'Flashcards'],
        defaultValue: 'Step-by-Step Guide',
      },
    ],
  },
  {
    id: 'cv_builder',
    name: 'CV Builder',
    category: 'Careers',
    desc: 'Create an ATS-optimized luxury CV and tailored cover letter with impact metrics.',
    icon: BookOpen,
    placeholder:
      'Share your target role, work history, education, achievements, and skills...',
    fields: [
      {
        key: 'careerLevel',
        label: 'Career Level',
        type: 'select',
        options: ['Graduate / Entry', 'Mid-Level Specialist', 'Senior / Lead', 'Executive'],
        defaultValue: 'Mid-Level Specialist',
      },
      {
        key: 'deliverable',
        label: 'Deliverable',
        type: 'select',
        options: ['CV + Cover Letter', 'CV Only', 'LinkedIn Profile Rewrite'],
        defaultValue: 'CV + Cover Letter',
      },
    ],
  },
  {
    id: 'presentation_creator',
    name: 'Presentation Creator',
    category: 'Strategy',
    desc: 'Generate slide-by-slide investor pitch decks, class presentations, and speaker notes.',
    icon: Presentation,
    placeholder:
      'Describe your presentation topic, key message, and audience...',
    fields: [
      {
        key: 'slides',
        label: 'Slide Count',
        type: 'select',
        options: ['6 Slides', '10 Slides', '12 Slides'],
        defaultValue: '10 Slides',
      },
      {
        key: 'audience',
        label: 'Audience',
        type: 'select',
        options: ['Investors / Board', 'Clients / Sales', 'Academic / Lecture', 'Team Workshop'],
        defaultValue: 'Investors / Board',
      },
    ],
  },
  {
    id: 'social_media_creator',
    name: 'Social Media Creator',
    category: 'Creative Studio',
    desc: 'Produce platform-native posts, hooks, carousel copy, and hashtag kits.',
    icon: Share2,
    placeholder:
      'Describe your product, announcement, or campaign theme...',
    fields: [
      {
        key: 'platform',
        label: 'Platform',
        type: 'select',
        options: ['LinkedIn', 'Instagram & Reels', 'X (Twitter) Thread', 'TikTok', 'WhatsApp Business'],
        defaultValue: 'LinkedIn',
      },
      {
        key: 'goal',
        label: 'Campaign Goal',
        type: 'select',
        options: ['Brand Awareness', 'Lead Generation', 'Product Launch', 'Thought Leadership'],
        defaultValue: 'Product Launch',
      },
    ],
  },
  {
    id: 'data_analysis',
    name: 'Data Analysis',
    category: 'Analytics',
    desc: 'Upload CSV/JSON or paste metrics to uncover trends, anomalies, and executive insights.',
    icon: BarChart3,
    placeholder:
      'Paste CSV/JSON data or attach a file, and specify what KPIs or trends to investigate...',
    acceptsFile: '.csv,.json,.txt,text/csv,application/json',
    fields: [
      {
        key: 'focus',
        label: 'Analysis Type',
        type: 'select',
        options: ['KPI & Trend Summary', 'Anomaly Detection', 'Forecasting Assumptions', 'Clean Table Audit'],
        defaultValue: 'KPI & Trend Summary',
      },
    ],
  },
  {
    id: 'productivity_assistant',
    name: 'Productivity Assistant',
    category: 'Workflows',
    desc: 'Turn notes, meetings, and goals into prioritized plans, checklists, and routines.',
    icon: CheckSquare,
    placeholder:
      'Paste messy meeting notes, your weekly goals, or a list of tasks to organize and prioritize...',
    fields: [
      {
        key: 'outputType',
        label: 'Deliverable',
        type: 'select',
        options: ['Prioritized Action Plan', 'Time-Blocked Schedule', 'Meeting Summary & Owners', 'Standard Operating Procedure'],
        defaultValue: 'Prioritized Action Plan',
      },
      {
        key: 'horizon',
        label: 'Time Horizon',
        type: 'select',
        options: ['Today', 'This Week', 'This Quarter'],
        defaultValue: 'This Week',
      },
    ],
  },
];

type StudioGroup = 'all' | 'creative' | 'research' | 'learning' | 'productivity';

const STUDIO_GROUPS: Array<{ id: StudioGroup; label: string; tools?: ToolId[] }> = [
  { id: 'all', label: 'All 16 Studios' },
  {
    id: 'creative',
    label: 'Creative Studio',
    tools: ['image_generator', 'writing_studio', 'social_media_creator', 'video_assistant', 'voice_assistant', 'website_builder'],
  },
  {
    id: 'research',
    label: 'Research Centre',
    tools: ['research_assistant', 'pdf_assistant', 'data_analysis', 'translator'],
  },
  {
    id: 'learning',
    label: 'Learning Centre',
    tools: ['learning_assistant', 'coding_assistant'],
  },
  {
    id: 'productivity',
    label: 'Productivity & Business',
    tools: ['productivity_assistant', 'business_planner', 'presentation_creator', 'cv_builder'],
  },
];

const WORKFLOW_TEMPLATES: Partial<Record<ToolId, Array<{ label: string; prompt: string }>>> = {
  research_assistant: [
    {
      label: 'Compare 2 Technologies',
      prompt: 'Compare battery electric vs. hybrid fleet adoption for East African commercial logistics with pros, costs, and infrastructure constraints.',
    },
    {
      label: 'Policy & Market Scan',
      prompt: 'Analyze recent global AI governance and data protection trends affecting small SaaS businesses.',
    },
  ],
  productivity_assistant: [
    {
      label: 'Weekly Sprint Plan',
      prompt: 'Organize my week across client outreach, product launch prep, team syncs, and deep-focus engineering blocks.',
    },
    {
      label: 'Standard Operating Procedure',
      prompt: 'Draft a clear 6-step client onboarding SOP checklist with owners and quality gates.',
    },
  ],
  business_planner: [
    {
      label: '90-Day SaaS Launch',
      prompt: 'Build a 90-day go-to-market plan with KES/USD pricing tiers, customer acquisition channels, and break-even assumptions.',
    },
  ],
};

interface ToolsStudioProps {
  initialTool?: ToolId;
  user?: UserProfile | null;
  onContinueInChat: (prompt: string, output: string) => void;
  onOpenVoiceAssistant?: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export function ToolsStudio({
  initialTool,
  user,
  onContinueInChat,
  onOpenVoiceAssistant,
  onNotify,
}: ToolsStudioProps) {
  const [groupFilter, setGroupFilter] = useState<StudioGroup>('all');
  const [selectedId, setSelectedId] = useState<ToolId>(initialTool || 'image_generator');
  const activeTool = useMemo(
    () => TOOLS.find((t) => t.id === selectedId) || TOOLS[0],
    [selectedId]
  );

  const visibleTools = useMemo(() => {
    const grp = STUDIO_GROUPS.find((g) => g.id === groupFilter);
    if (!grp?.tools) return TOOLS;
    return TOOLS.filter((t) => grp.tools!.includes(t.id));
  }, [groupFilter]);

  const [prompt, setPrompt] = useState('');
  const [options, setOptions] = useState<Record<string, string>>({});
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [loading, setLoading] = useState(false);
  const [output, setOutput] = useState('');
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [copied, setCopied] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [recording, setRecording] = useState(false);
  const [playingAudio, setPlayingAudio] = useState(false);

  // Interactive Learning Centre Quiz state
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizQuestions, setQuizQuestions] = useState<LearningQuizQuestion[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [savingQuizProgress, setSavingQuizProgress] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  const selectTool = (id: ToolId) => {
    setSelectedId(id);
    setOutput('');
    setSources([]);
    setQuizQuestions([]);
    setQuizAnswers({});
    setQuizSubmitted(false);
    setAttachment(null);
    const meta = TOOLS.find((t) => t.id === id);
    if (meta) {
      const defaults: Record<string, string> = {};
      meta.fields.forEach((f) => {
        defaults[f.key] = f.defaultValue;
      });
      setOptions(defaults);
    }
  };

  useEffect(() => {
    if (initialTool) {
      selectTool(initialTool);
    }
  }, [initialTool]);

  const currentOptions = useMemo(() => {
    const merged: Record<string, string> = {};
    activeTool.fields.forEach((f) => {
      merged[f.key] = options[f.key] || f.defaultValue;
    });
    return merged;
  }, [activeTool, options]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      onNotify('File size exceeds 12 MB limit.', 'error');
      return;
    }
    try {
      const base64Data = await fileToBase64(file);
      const mime = file.type || 'text/plain';
      setAttachment({
        id: `tool_att_${Date.now()}`,
        name: file.name,
        mimeType: mime,
        sizeBytes: file.size,
        kind: mime.startsWith('image/')
          ? 'image'
          : mime === 'application/pdf'
            ? 'pdf'
            : 'document',
        base64Data,
      });
    } catch {
      onNotify('Failed to read selected file.', 'error');
    }
  };

  const handleRun = async () => {
    if (!prompt.trim() && !attachment) {
      onNotify('Please enter instructions or attach a file.', 'error');
      return;
    }
    setLoading(true);
    setQuizQuestions([]);
    setQuizSubmitted(false);
    try {
      const res = await apiFetch<{ output: string; sources?: GroundingSource[] }>('/api/tools/run', {
        method: 'POST',
        body: JSON.stringify({
          toolId: activeTool.id,
          prompt: prompt.trim(),
          options: currentOptions,
          attachments: attachment
            ? [
                {
                  name: attachment.name,
                  mimeType: attachment.mimeType,
                  base64Data: attachment.base64Data,
                },
              ]
            : [],
        }),
      });
      setOutput(res.output);
      setSources(res.sources || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Tool run failed.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateQuiz = async () => {
    const topicText = prompt.trim() || 'Core Concepts & Problem Solving';
    setQuizLoading(true);
    setQuizSubmitted(false);
    setQuizAnswers({});
    try {
      const res = await apiFetch<{ questions: LearningQuizQuestion[] }>('/api/learning/quiz', {
        method: 'POST',
        body: JSON.stringify({
          topic: topicText,
          level: currentOptions.level || 'University / College',
          count: 5,
        }),
      });
      setQuizQuestions(res.questions || []);
      onNotify('Interactive 5-question practice quiz ready!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not generate quiz.', 'error');
    } finally {
      setQuizLoading(false);
    }
  };

  const handleCheckAndSaveQuiz = async () => {
    if (quizQuestions.length === 0) return;
    setQuizSubmitted(true);
    const correct = quizQuestions.filter((q) => quizAnswers[q.id] === q.correctIndex).length;
    if (!user) {
      onNotify(`Score: ${correct}/${quizQuestions.length}. Sign in to save learning progress.`);
      return;
    }
    setSavingQuizProgress(true);
    try {
      await apiFetch('/api/learning/progress', {
        method: 'POST',
        body: JSON.stringify({
          topic: prompt.trim() || 'General Study',
          level: currentOptions.level || 'University / College',
          correctAnswers: correct,
          totalQuestions: quizQuestions.length,
        }),
      });
      onNotify(`Saved score (${correct}/${quizQuestions.length}) to your Learning Progress!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save quiz score.', 'error');
    } finally {
      setSavingQuizProgress(false);
    }
  };

  const handleSaveToNotes = async () => {
    if (!user) {
      onNotify('Sign in to save studio outputs to your Personal Library Notes.', 'error');
      return;
    }
    if (!output.trim()) return;
    setSavingNote(true);
    try {
      await apiFetch('/api/workspace/notes', {
        method: 'POST',
        body: JSON.stringify({
          title: `${activeTool.name}: ${(prompt.trim() || 'Studio Note').slice(0, 64)}`,
          content: output,
          tags: [activeTool.category.toLowerCase()],
        }),
      });
      onNotify('Saved to your Personal Library Notes.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save note.', 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleVoiceStudioToggle = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      audioChunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = String(reader.result || '');
          const base64Audio = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
          setLoading(true);
          try {
            const tr = await apiFetch<{ transcript: string }>('/api/gemini/transcribe', {
              method: 'POST',
              body: JSON.stringify({ base64Audio, mimeType: blob.type || 'audio/webm' }),
            });
            setPrompt(tr.transcript);
            const res = await apiFetch<{ output: string }>('/api/tools/run', {
              method: 'POST',
              body: JSON.stringify({
                toolId: 'voice_assistant',
                prompt: tr.transcript,
                options: currentOptions,
              }),
            });
            setOutput(res.output);
          } catch (err) {
            onNotify(err instanceof Error ? err.message : 'Voice processing failed.', 'error');
          } finally {
            setLoading(false);
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      onNotify('Microphone permission is required for Voice Assistant.', 'error');
    }
  };

  const handleSpeakOutput = async () => {
    if (!output.trim()) return;
    setPlayingAudio(true);
    try {
      const res = await apiFetch<{ base64Audio: string; mimeType: string }>('/api/gemini/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: output,
          voiceName: currentOptions.voiceName || 'Kore',
        }),
      });
      const audio = new Audio(`data:${res.mimeType};base64,${res.base64Audio}`);
      audio.onended = () => setPlayingAudio(false);
      await audio.play();
    } catch (err) {
      setPlayingAudio(false);
      onNotify(err instanceof Error ? err.message : 'Speech playback failed.', 'error');
    }
  };

  const extractedSvg = useMemo(() => {
    if (activeTool.id !== 'image_generator' || !output) return null;
    const match = output.match(/```svg\s*([\s\S]*?)```/i) || output.match(/(<svg[\s\S]*?<\/svg>)/i);
    if (!match) return null;
    const raw = match[1].trim();
    if (!raw.startsWith('<svg')) return null;
    return raw;
  }, [activeTool.id, output]);

  const extractedHtml = useMemo(() => {
    if (activeTool.id !== 'website_builder' || !output) return null;
    const match = output.match(/```html\s*([\s\S]*?)```/i);
    return match ? match[1].trim() : null;
  }, [activeTool.id, output]);

  const handleDownloadSvg = () => {
    if (!extractedSvg) return;
    const blob = new Blob([extractedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `genius-ai-artwork-${Date.now()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadHtml = () => {
    if (!extractedHtml) return;
    const blob = new Blob([extractedHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `genius-ai-site-${Date.now()}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const ActiveIcon = activeTool.icon;

  return (
    <div className="h-full overflow-y-auto bg-[#FFFDF9] px-4 py-6 sm:px-6 dark:bg-[#211B1B]">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Studio Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-[#DFD2C1] pb-5 sm:flex-row sm:items-end dark:border-[#42352F]">
          <div>
            <p className="text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
              GENIUS AI Toolkit
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-[#211B1B] sm:text-3xl font-display dark:text-[#F3E9DC]">
              16 Specialized AI Studios
            </h1>
          </div>
          <p className="max-w-md text-xs leading-relaxed text-[#42352F] dark:text-[#D9CCBE]">
            Select any studio below for structured creation, research, voice, and real-time export.
          </p>
        </div>

        {/* Studio Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {STUDIO_GROUPS.map((grp) => {
            const active = groupFilter === grp.id;
            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => {
                  setGroupFilter(grp.id);
                  if (grp.tools && !grp.tools.includes(activeTool.id)) {
                    selectTool(grp.tools[0]);
                  }
                }}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#211B1B] text-[#F3E9DC] dark:bg-[#D8B77C] dark:text-[#211B1B]'
                    : 'border border-[#DFD2C1] bg-[#FFFDF9] text-[#42352F] hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#D9CCBE]'
                }`}
              >
                {grp.label}
              </button>
            );
          })}
        </div>

        {/* Studio Selector Grid */}
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
          {visibleTools.map((tool) => {
            const Icon = tool.icon;
            const active = tool.id === activeTool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => selectTool(tool.id)}
                className={`flex flex-col items-start gap-2 rounded-2xl border p-3 text-left transition ${
                  active
                    ? 'border-[#D8B77C] bg-[#211B1B] text-[#F3E9DC] shadow-md dark:bg-[#D8B77C] dark:text-[#211B1B]'
                    : 'border-[#DFD2C1] bg-[#FFFDF9] text-[#211B1B] hover:border-[#D8B77C] hover:bg-[#F3E9DC]/50 dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC] dark:hover:border-[#D8B77C]/60'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${
                    active
                      ? 'text-[#D8B77C] dark:text-[#211B1B]'
                      : 'text-[#846128] dark:text-[#E8CEA0]'
                  }`}
                />
                <span className="line-clamp-2 text-xs font-semibold leading-snug">
                  {tool.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Studio Workspace */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Input Panel */}
          <div className="surface-porcelain rounded-3xl p-5 sm:p-6 lg:col-span-5">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#D8B77C]/30 bg-[#F3E9DC] text-[#805D68] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#E8CEA0]">
                <ActiveIcon className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold text-[#846128] dark:text-[#E8CEA0]">
                  {activeTool.category}
                </p>
                <h2 className="text-xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                  {activeTool.name}
                </h2>
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-[#42352F] dark:text-[#D9CCBE]">
              {activeTool.desc}
            </p>

            {activeTool.id === 'image_generator' && (
              <div className="surface-blush mt-4 rounded-2xl border p-3.5 text-xs">
                <p className="font-semibold">Imagine it. Create it. — Vector SVG Studio</p>
                <p className="mt-1 leading-relaxed">
                  Creates crisp downloadable SVG illustrations directly via Gemini. Photorealistic raster generation (<code className="font-mono">gemini-3.1-flash-lite-image</code>) requires a billing-enabled Gemini API key in Settings &gt; Secrets.
                </p>
              </div>
            )}

            <div className="mt-4 space-y-3">
              {activeTool.fields.map((field) => (
                <div key={field.key}>
                  <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                    {field.label}
                  </label>
                  <select
                    value={currentOptions[field.key]}
                    onChange={(e) =>
                      setOptions((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  >
                    {field.options?.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              ))}

              {activeTool.acceptsFile && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                    Attach Source File
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-[#D8B77C]/65 bg-[#F3E9DC]/55 px-3.5 py-2.5 text-xs text-[#42352F] hover:border-[#D8B77C] dark:bg-[#211B1B] dark:text-[#D9CCBE]">
                    <span className="flex items-center gap-2 truncate">
                      <Upload className="h-4 w-4 shrink-0 text-[#846128] dark:text-[#D8B77C]" />
                      <span className="truncate">
                        {attachment
                          ? `${attachment.name} (${formatBytes(attachment.sizeBytes)})`
                          : 'Upload file from device'}
                      </span>
                    </span>
                    <input
                      type="file"
                      accept={activeTool.acceptsFile}
                      className="hidden"
                      onChange={(e) => handleFile(e.target.files?.[0])}
                    />
                  </label>
                </div>
              )}

              {activeTool.id === 'voice_assistant' && (
                <div className="space-y-2">
                  {onOpenVoiceAssistant && (
                    <button
                      type="button"
                      onClick={onOpenVoiceAssistant}
                      className="btn-obsidian flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold"
                    >
                      <AudioLines className="h-4 w-4" />
                      <span>Open Interactive Two-Way Voice Companion</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleVoiceStudioToggle}
                    className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition ${
                      recording
                        ? 'bg-[#805D68] text-[#FFFDF9]'
                        : 'border border-[#D8B77C]/50 bg-[#F3E9DC] text-[#211B1B] hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]'
                    }`}
                  >
                    {recording ? (
                      <>
                        <MicOff className="h-4 w-4" />
                        <span>Stop Recording & Process Voice</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                        <span>Record Quick Voice Turn</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {WORKFLOW_TEMPLATES[activeTool.id] && (
                <div>
                  <p className="mb-1.5 text-[11px] font-semibold text-[#846128] dark:text-[#E8CEA0]">
                    Reusable Workflow Templates
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {WORKFLOW_TEMPLATES[activeTool.id]!.map((tpl) => (
                      <button
                        key={tpl.label}
                        type="button"
                        onClick={() => setPrompt(tpl.prompt)}
                        className="rounded-xl border border-[#DFD2C1] bg-[#F3E9DC]/70 px-2.5 py-1 text-[11px] font-medium text-[#211B1B] transition hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                  Instructions &amp; Content
                </label>
                <textarea
                  rows={5}
                  spellCheck={true}
                  autoCorrect="on"
                  autoCapitalize="sentences"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder={activeTool.placeholder}
                  className="w-full rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-3.5 text-sm text-[#211B1B] placeholder:text-[#705D54] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC] dark:placeholder:text-[#A99B8F]"
                />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleRun}
                className="btn-champagne flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Thinking through your request...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Run {activeTool.name}</span>
                  </>
                )}
              </button>

              {activeTool.id === 'learning_assistant' && (
                <button
                  type="button"
                  disabled={quizLoading}
                  onClick={handleGenerateQuiz}
                  className="btn-obsidian flex w-full items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold disabled:opacity-60"
                >
                  {quizLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Building 5-Question Quiz...</span>
                    </>
                  ) : (
                    <>
                      <GraduationCap className="h-4 w-4" />
                      <span>Generate Interactive Practice Quiz</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Output Panel */}
          <div className="surface-porcelain flex min-h-[420px] flex-col rounded-3xl p-5 sm:p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DFD2C1] pb-3 dark:border-[#42352F]">
              <span className="text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
                Studio Output
              </span>
              {output && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeTool.id === 'voice_assistant' && (
                    <button
                      type="button"
                      onClick={handleSpeakOutput}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8B77C]/45 bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#846128] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#E8CEA0]"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>{playingAudio ? 'Playing...' : 'Speak Reply'}</span>
                    </button>
                  )}
                  {extractedSvg && (
                    <button
                      type="button"
                      onClick={handleDownloadSvg}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8B77C]/45 bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#846128] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#E8CEA0]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download SVG</span>
                    </button>
                  )}
                  {extractedHtml && (
                    <button
                      type="button"
                      onClick={handleDownloadHtml}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8B77C]/45 bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#846128] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#E8CEA0]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download HTML</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingNote}
                    onClick={handleSaveToNotes}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#211B1B] hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5 text-[#846128] dark:text-[#D8B77C]" />
                    <span>{savingNote ? 'Saving...' : 'Save to Notes'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(output);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1600);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onContinueInChat(`[${activeTool.name}] ${prompt}`, output)}
                    className="btn-obsidian rounded-xl px-3 py-1.5 text-xs font-medium"
                  >
                    Continue in Chat
                  </button>
                </div>
              )}
            </div>

            <div className="mt-4 flex-1 overflow-y-auto">
              {loading || quizLoading ? (
                <div className="flex h-64 flex-col items-center justify-center gap-3 text-sm text-[#42352F] dark:text-[#D9CCBE]">
                  <Loader2 className="h-7 w-7 animate-spin text-[#D8B77C]" />
                  <span>{quizLoading ? 'Preparing interactive practice quiz...' : 'Thinking through your request...'}</span>
                </div>
              ) : quizQuestions.length > 0 ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D8B77C]/45 bg-[#F3E9DC] p-3.5 text-xs dark:border-[#42352F] dark:bg-[#211B1B]">
                    <div>
                      <p className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                        Interactive Practice Check ({quizQuestions.length} Questions)
                      </p>
                      <p className="text-[#42352F] dark:text-[#D9CCBE]">
                        Select your answers below and submit to review explanations and record mastery.
                      </p>
                    </div>
                    {quizSubmitted && (
                      <span className="font-semibold text-[#846128] tabular-nums dark:text-[#E8CEA0]">
                        Score: {quizQuestions.filter((q) => quizAnswers[q.id] === q.correctIndex).length} / {quizQuestions.length}
                      </span>
                    )}
                  </div>

                  {quizQuestions.map((q, qIdx) => {
                    const picked = quizAnswers[q.id];
                    return (
                      <div
                        key={q.id}
                        className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 text-xs dark:border-[#42352F] dark:bg-[#211B1B]"
                      >
                        <p className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                          {qIdx + 1}. {q.question}
                        </p>
                        <div className="mt-2.5 grid gap-1.5">
                          {q.options.map((opt, optIdx) => {
                            const selected = picked === optIdx;
                            const isCorrect = q.correctIndex === optIdx;
                            let stateCls =
                              'border-[#DFD2C1] bg-[#FFFDF9] text-[#211B1B] hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]';
                            if (quizSubmitted) {
                              if (isCorrect) {
                                stateCls = 'border-[#16A34A] bg-[#16A34A]/15 text-[#15803D] dark:text-[#4ADE80] font-semibold';
                              } else if (selected && !isCorrect) {
                                stateCls = 'border-[#805D68] bg-[#805D68]/20 text-[#805D68] dark:text-[#E5C9D2]';
                              }
                            } else if (selected) {
                              stateCls = 'border-[#D8B77C] bg-[#F3E9DC] font-semibold text-[#211B1B] dark:bg-[#3A2E2B] dark:text-[#E8CEA0]';
                            }
                            return (
                              <button
                                key={optIdx}
                                type="button"
                                disabled={quizSubmitted}
                                onClick={() =>
                                  setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                                }
                                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${stateCls}`}
                              >
                                <span>{opt}</span>
                                {quizSubmitted && isCorrect && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                                {quizSubmitted && selected && !isCorrect && <XCircle className="h-4 w-4 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                        {quizSubmitted && q.explanation && (
                          <p className="mt-2.5 rounded-xl bg-[#F3E9DC]/70 p-2.5 text-[11px] leading-relaxed text-[#42352F] dark:bg-[#302626] dark:text-[#D9CCBE]">
                            <strong>Explanation:</strong> {q.explanation}
                          </p>
                        )}
                      </div>
                    );
                  })}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {!quizSubmitted ? (
                      <button
                        type="button"
                        disabled={savingQuizProgress}
                        onClick={handleCheckAndSaveQuiz}
                        className="btn-champagne rounded-xl px-5 py-2.5 text-xs font-semibold"
                      >
                        {savingQuizProgress ? 'Saving...' : 'Check Answers & Save Progress'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleGenerateQuiz}
                        className="btn-obsidian rounded-xl px-5 py-2.5 text-xs font-semibold"
                      >
                        Try New Questions
                      </button>
                    )}
                  </div>
                </div>
              ) : output ? (
                <div className="space-y-4">
                  {extractedSvg && (
                    <div className="overflow-hidden rounded-2xl border border-[#D8B77C]/35 bg-[#FFFDF9] p-4 dark:border-[#42352F] dark:bg-[#211B1B]">
                      <p className="mb-2 text-[11px] font-semibold text-[#846128] dark:text-[#E8CEA0]">
                        Rendered Vector Artwork Preview
                      </p>
                      <div className="flex max-h-[340px] items-center justify-center overflow-hidden rounded-xl bg-[#FFFDF9] p-4 dark:bg-[#191414]">
                        <img
                          src={`data:image/svg+xml;utf8,${encodeURIComponent(extractedSvg)}`}
                          alt="Generated GENIUS AI Vector Illustration"
                          className="max-h-[300px] w-auto object-contain"
                        />
                      </div>
                    </div>
                  )}

                  {extractedHtml && (
                    <div className="overflow-hidden rounded-2xl border border-[#D8B77C]/35 bg-[#FFFDF9] dark:border-[#42352F] dark:bg-[#211B1B]">
                      <div className="flex items-center justify-between border-b border-[#DFD2C1] bg-[#F3E9DC] px-3.5 py-2 text-xs text-[#846128] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#E8CEA0]">
                        <span className="font-semibold">Sandboxed Webpage Preview</span>
                        <Globe className="h-3.5 w-3.5" />
                      </div>
                      <iframe
                        title="Website Builder Preview"
                        sandbox=""
                        srcDoc={extractedHtml}
                        className="h-[340px] w-full bg-[#FFFDF9]"
                      />
                    </div>
                  )}

                  <MarkdownRenderer content={output} />

                  {sources.length > 0 && (
                    <div className="border-t border-[#DFD2C1] pt-3 dark:border-[#42352F]">
                      <p className="mb-2 text-[11px] font-semibold tracking-wide text-[#846128] uppercase dark:text-[#E8CEA0]">
                        Verified Sources
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {sources.map((src) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex max-w-[260px] items-center gap-1.5 truncate rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-1 text-xs text-[#211B1B] hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                          >
                            <Globe className="h-3 w-3 shrink-0 text-[#846128] dark:text-[#D8B77C]" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-center">
                  <img
                    src="/src/assets/images/genius_studio_abstract_1796889479543.jpg"
                    alt="GENIUS Studio visual"
                    referrerPolicy="no-referrer"
                    className="h-32 w-44 rounded-2xl border border-[#D8B77C]/35 object-cover shadow-sm"
                  />
                  <h3 className="mt-4 text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                    Ready in {activeTool.name}
                  </h3>
                  <p className="mt-1 max-w-sm text-xs leading-relaxed text-[#705D54] dark:text-[#A99B8F]">
                    Configure your studio options on the left and run your request. Generated drafts can be copied, saved to Notes, downloaded, or continued directly in Main AI Chat.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
