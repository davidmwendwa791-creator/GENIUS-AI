import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/**
 * Shows a real install action only when the browser has actually offered one.
 * Browsers that do not support installation (or already installed the app) see
 * nothing, so the control is never a dead button.
 */
export function InstallAppButton() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setPromptEvent(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!promptEvent) return null;

  return (
    <button
      type="button"
      aria-label="Install GENIUS AI"
      onClick={async () => {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome !== 'accepted') setPromptEvent(null);
      }}
      className="hidden rounded-xl p-2 text-[#42352F] transition hover:bg-[#F3E9DC] sm:block dark:text-[#D9CCBE] dark:hover:bg-[#302626]"
    >
      <Download className="h-5 w-5" />
    </button>
  );
}
