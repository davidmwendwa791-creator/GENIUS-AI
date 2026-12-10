import {
  AudioLines,
  BarChart3,
  Briefcase,
  Camera,
  Code2,
  FileText,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Languages,
  Layout,
  LayoutGrid,
  Mic,
  Palette,
  PenTool,
  Plus,
  Presentation,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import type { ChatMode, ToolId } from '../types/genius.ts';

interface PlusMenuProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onOpenCamera: () => void;
  onOpenGallery: () => void;
  onOpenDocuments: () => void;
  onOpenImageGen: () => void;
  onOpenVoiceAssistant: () => void;
  onStartVoiceInput: () => void;
  onSelectMode: (mode: ChatMode) => void;
  onOpenAllTools: (tool?: ToolId) => void;
}

export function PlusMenu({
  open,
  onToggle,
  onClose,
  onOpenCamera,
  onOpenGallery,
  onOpenDocuments,
  onOpenImageGen,
  onOpenVoiceAssistant,
  onStartVoiceInput,
  onSelectMode,
  onOpenAllTools,
}: PlusMenuProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open, onClose]);

  const actions = [
    {
      label: 'Camera',
      desc: 'Snap a live photo',
      icon: Camera,
      tone: 'bg-[#805D68]/15 text-[#805D68] dark:bg-[#805D68]/25 dark:text-[#E5C9D2]',
      onClick: () => {
        onClose();
        onOpenCamera();
      },
    },
    {
      label: 'Photo Gallery',
      desc: 'Upload from device',
      icon: ImageIcon,
      tone: 'bg-[#F3E9DC] text-[#846128] dark:bg-[#211B1B] dark:text-[#E8CEA0]',
      onClick: () => {
        onClose();
        onOpenGallery();
      },
    },
    {
      label: 'Documents & PDFs',
      desc: 'PDF, CSV, TXT, code',
      icon: FileText,
      tone: 'bg-[#F3E9DC] text-[#211B1B] dark:bg-[#211B1B] dark:text-[#F3E9DC]',
      onClick: () => {
        onClose();
        onOpenDocuments();
      },
    },
    {
      label: 'Image Generation',
      desc: 'Imagine & craft visuals',
      icon: Palette,
      tone: 'bg-[#805D68]/15 text-[#805D68] dark:bg-[#805D68]/25 dark:text-[#E5C9D2]',
      onClick: () => {
        onClose();
        onOpenImageGen();
      },
    },
    {
      label: 'Voice Assistant',
      desc: 'Two-way spoken AI',
      icon: AudioLines,
      tone: 'bg-[#D8B77C] text-[#211B1B]',
      onClick: () => {
        onClose();
        onOpenVoiceAssistant();
      },
    },
    {
      label: 'Voice Input',
      desc: 'Speak to transcribe',
      icon: Mic,
      tone: 'bg-[#F3E9DC] text-[#846128] dark:bg-[#211B1B] dark:text-[#E8CEA0]',
      onClick: () => {
        onClose();
        onStartVoiceInput();
      },
    },
    {
      label: 'Deep Research',
      desc: 'Web-grounded brief',
      icon: Globe,
      tone: 'bg-[#F3E9DC] text-[#211B1B] dark:bg-[#211B1B] dark:text-[#F3E9DC]',
      onClick: () => {
        onClose();
        onSelectMode('research');
      },
    },
    {
      label: 'Writing Studio',
      desc: 'Essays, copy & speeches',
      icon: PenTool,
      tone: 'bg-[#805D68]/15 text-[#805D68] dark:bg-[#805D68]/25 dark:text-[#E5C9D2]',
      onClick: () => {
        onClose();
        onSelectMode('writing');
      },
    },
    {
      label: 'Coding Assistant',
      desc: 'Build, debug & review',
      icon: Code2,
      tone: 'bg-[#F3E9DC] text-[#846128] dark:bg-[#211B1B] dark:text-[#E8CEA0]',
      onClick: () => {
        onClose();
        onSelectMode('coding');
      },
    },
    {
      label: 'Website Builder',
      desc: 'Live HTML & Tailwind',
      icon: Layout,
      tone: 'bg-[#F3E9DC] text-[#211B1B] dark:bg-[#211B1B] dark:text-[#F3E9DC]',
      onClick: () => {
        onClose();
        onOpenAllTools('website_builder');
      },
    },
    {
      label: 'Business Planner',
      desc: 'Strategy & 90-day plan',
      icon: Briefcase,
      tone: 'bg-[#F3E9DC] text-[#846128] dark:bg-[#211B1B] dark:text-[#E8CEA0]',
      onClick: () => {
        onClose();
        onOpenAllTools('business_planner');
      },
    },
    {
      label: 'Translation',
      desc: 'Multilingual precision',
      icon: Languages,
      tone: 'bg-[#805D68]/15 text-[#805D68] dark:bg-[#805D68]/25 dark:text-[#E5C9D2]',
      onClick: () => {
        onClose();
        onSelectMode('translation');
      },
    },
    {
      label: 'Learning Assistant',
      desc: 'Math, STEM & tutoring',
      icon: GraduationCap,
      tone: 'bg-[#F3E9DC] text-[#211B1B] dark:bg-[#211B1B] dark:text-[#F3E9DC]',
      onClick: () => {
        onClose();
        onSelectMode('education');
      },
    },
    {
      label: 'Presentation Creator',
      desc: 'Decks & speaker notes',
      icon: Presentation,
      tone: 'bg-[#F3E9DC] text-[#846128] dark:bg-[#211B1B] dark:text-[#E8CEA0]',
      onClick: () => {
        onClose();
        onOpenAllTools('presentation_creator');
      },
    },
    {
      label: 'Data Analysis',
      desc: 'CSV, JSON & KPI audit',
      icon: BarChart3,
      tone: 'bg-[#F3E9DC] text-[#211B1B] dark:bg-[#211B1B] dark:text-[#F3E9DC]',
      onClick: () => {
        onClose();
        onOpenAllTools('data_analysis');
      },
    },
    {
      label: 'Explore More Tools',
      desc: 'All 16 AI studios',
      icon: LayoutGrid,
      tone: 'bg-[#211B1B] text-[#F3E9DC] dark:bg-[#D8B77C] dark:text-[#211B1B]',
      onClick: () => {
        onClose();
        onOpenAllTools();
      },
    },
  ];

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label="Open AI actions and capabilities menu"
        className={`flex h-11 w-11 items-center justify-center rounded-2xl transition-all duration-150 ${
          open ? 'btn-obsidian shadow-md' : 'btn-champagne'
        }`}
      >
        {open ? <X className="h-5 w-5" /> : <Plus className="h-5 w-5 stroke-[2.4]" />}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="surface-porcelain absolute bottom-14 left-0 z-40 max-h-[68vh] w-[328px] overflow-y-auto rounded-3xl p-3 sm:w-[430px]"
          >
            <div className="mb-2 flex items-center justify-between px-2 pt-1">
              <span className="text-xs font-semibold tracking-wide text-[#846128] dark:text-[#E8CEA0]">
                GENIUS Actions &amp; Capabilities
              </span>
              <span className="text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                16 capabilities
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {actions.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    className="flex items-center gap-2.5 rounded-2xl border border-transparent bg-[#FFFDF9]/90 p-2 text-left transition hover:border-[#D8B77C]/55 hover:bg-[#F3E9DC]/65 dark:bg-[#211B1B]/75 dark:hover:border-[#D8B77C]/45 dark:hover:bg-[#382C2B]"
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#D8B77C]/20 ${item.tone}`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                        {item.label}
                      </span>
                      <span className="block truncate text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                        {item.desc}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
