import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  Building2,
  Camera,
  Check,
  CheckSquare,
  Copy,
  Download,
  FileText,
  FolderKanban,
  KeyRound,
  LifeBuoy,
  LogOut,
  NotebookPen,
  Plus,
  Save,
  Shield,
  Square,
  Trash2,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch, formatBytes, getAuthToken } from '../lib/api.ts';
import { COUNTRY_CODES } from '../lib/countries.ts';
import type {
  AccountType,
  Conversation,
  DeveloperApiKey,
  LearningTopicProgress,
  SubscriptionPlan,
  SupportTicket,
  TeamWorkspace,
  UploadedFileRecord,
  UserProfile,
  WorkspaceNote,
  WorkspaceProject,
} from '../types/genius.ts';

interface AccountDashboardProps {
  user: UserProfile | null;
  conversations: Conversation[];
  onOpenAuth: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onSignOut: () => void;
  onAccountDeleted?: () => void;
  onSelectConversation: (id: string) => void;
  onNavigateTab: (tab: 'plans' | 'admin') => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

type DashboardSection = 'profile' | 'library' | 'business' | 'support';

async function resizeAvatarToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });
    const maxDim = 256;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing unavailable.');
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.84);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function AccountDashboard({
  user,
  conversations,
  onOpenAuth,
  onUserUpdated,
  onSignOut,
  onAccountDeleted,
  onSelectConversation,
  onNavigateTab,
  onNotify,
}: AccountDashboardProps) {
  const [section, setSection] = useState<DashboardSection>('profile');

  const [plan, setPlan] = useState<SubscriptionPlan | null>(null);
  const [monthlyUsage, setMonthlyUsage] = useState(0);
  const [files, setFiles] = useState<UploadedFileRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);

  // Workspace Library State
  const [notes, setNotes] = useState<WorkspaceNote[]>([]);
  const [projects, setProjects] = useState<WorkspaceProject[]>([]);
  const [learningProgress, setLearningProgress] = useState<LearningTopicProgress[]>([]);

  // Business & API State
  const [workspaces, setWorkspaces] = useState<TeamWorkspace[]>([]);
  const [apiKeys, setApiKeys] = useState<DeveloperApiKey[]>([]);
  const [newApiKeyRaw, setNewApiKeyRaw] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // Profile Form State
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [countryCode, setCountryCode] = useState(user?.countryCode || '+254');
  const [phoneNumber, setPhoneNumber] = useState(user?.phoneNumber || '');
  const [accountType, setAccountType] = useState<AccountType>(user?.accountType || 'individual');
  const [companyName, setCompanyName] = useState(user?.companyName || '');
  const [preferredLanguage, setPreferredLanguage] = useState(user?.preferredLanguage || 'English');
  const [bio, setBio] = useState(user?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [savingAvatar, setSavingAvatar] = useState(false);

  // Password & Privacy Rights State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [exportingArchive, setExportingArchive] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Notes Form State
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteTags, setNoteTags] = useState('');
  const [noteContent, setNoteContent] = useState('');

  // Projects Form State
  const [projectName, setProjectName] = useState('');
  const [projectDesc, setProjectDesc] = useState('');
  const [taskInputs, setTaskInputs] = useState<Record<string, string>>({});

  // Workspaces & API Keys Form State
  const [wsName, setWsName] = useState('');
  const [wsDesc, setWsDesc] = useState('');
  const [memberEmailByWs, setMemberEmailByWs] = useState<Record<string, string>>({});
  const [memberRoleByWs, setMemberRoleByWs] = useState<Record<string, 'editor' | 'viewer'>>({});
  const [apiKeyName, setApiKeyName] = useState('');

  // Support Ticket Form State
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketCategory, setTicketCategory] = useState<'general' | 'billing' | 'technical'>('general');
  const [ticketMessage, setTicketMessage] = useState('');

  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName);
    setCountryCode(user.countryCode);
    setPhoneNumber(user.phoneNumber);
    setAccountType(user.accountType);
    setCompanyName(user.companyName);
    setPreferredLanguage(user.preferredLanguage);
    setBio(user.bio);
    setAvatarUrl(user.avatarUrl || '');

    Promise.all([
      apiFetch<{ user: UserProfile; plan: SubscriptionPlan; monthlyUsage: number }>('/api/auth/me'),
      apiFetch<{ files: UploadedFileRecord[] }>('/api/files'),
      apiFetch<{ tickets: SupportTicket[] }>('/api/support/my'),
      apiFetch<{ notes: WorkspaceNote[] }>('/api/workspace/notes'),
      apiFetch<{ projects: WorkspaceProject[] }>('/api/workspace/projects'),
      apiFetch<{ progress: LearningTopicProgress[] }>('/api/learning/progress'),
      apiFetch<{ workspaces: TeamWorkspace[] }>('/api/workspaces'),
      apiFetch<{ keys: DeveloperApiKey[] }>('/api/developer/keys'),
    ])
      .then(([me, fRes, tRes, nRes, pRes, lRes, wRes, kRes]) => {
        setPlan(me.plan);
        setMonthlyUsage(me.monthlyUsage);
        setFiles(fRes.files);
        setTickets(tRes.tickets);
        setNotes(nRes.notes);
        setProjects(pRes.projects);
        setLearningProgress(lRes.progress);
        setWorkspaces(wRes.workspaces);
        setApiKeys(kRes.keys);
      })
      .catch(() => undefined);
  }, [user]);

  if (!user) {
    return (
      <div className="flex h-full items-center justify-center bg-[#FFFDF9] p-6 dark:bg-[#211B1B]">
        <div className="surface-porcelain max-w-md rounded-3xl p-8 text-center">
          <UserIcon className="mx-auto h-10 w-10 text-[#846128] dark:text-[#D8B77C]" />
          <h2 className="mt-4 text-2xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
            Private User Dashboard
          </h2>
          <p className="mt-2 text-sm text-[#42352F] dark:text-[#D9CCBE]">
            Sign in or create an account to manage your profile, personal notes &amp; projects, learning progress, team workspaces, API keys, and privacy rights.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="btn-champagne mt-6 rounded-xl px-6 py-3 text-sm font-semibold"
          >
            Sign In or Register
          </button>
        </div>
      </div>
    );
  }

  const handleAvatarUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('Please select a PNG, JPG, or WEBP image.', 'error');
      return;
    }
    setSavingAvatar(true);
    try {
      const dataUrl = await resizeAvatarToDataUrl(file);
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: dataUrl }),
      });
      setAvatarUrl(res.user.avatarUrl || dataUrl);
      onUserUpdated(res.user);
      onNotify('Profile picture updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update profile picture.', 'error');
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setSavingAvatar(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ avatarUrl: '' }),
      });
      setAvatarUrl('');
      onUserUpdated(res.user);
      onNotify('Profile picture removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not remove profile picture.', 'error');
    } finally {
      setSavingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          countryCode,
          phoneNumber,
          accountType,
          companyName,
          preferredLanguage,
          bio,
          avatarUrl,
        }),
      });
      onUserUpdated(res.user);
      onNotify('Profile saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update profile.', 'error');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      onNotify('Password updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Password update failed.', 'error');
    }
  };

  const handleExportArchive = async () => {
    setExportingArchive(true);
    try {
      const token = getAuthToken();
      const res = await fetch('/api/auth/export', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Could not export account data.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `genius-ai-export-${user.id.slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      onNotify('Personal data archive downloaded.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed.', 'error');
    } finally {
      setExportingArchive(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      onNotify('Type DELETE exactly to confirm permanent account deletion.', 'error');
      return;
    }
    setDeletingAccount(true);
    try {
      await apiFetch('/api/auth/account', {
        method: 'DELETE',
        body: JSON.stringify({
          confirmText: deleteConfirmText.trim(),
          password: deletePassword.trim() || undefined,
        }),
      });
      setDeleteConfirmText('');
      setDeletePassword('');
      if (onAccountDeleted) {
        onAccountDeleted();
      } else {
        onSignOut();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Account deletion failed.', 'error');
    } finally {
      setDeletingAccount(false);
    }
  };

  // Notes Handlers
  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedTags = noteTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    try {
      if (editingNoteId) {
        const res = await apiFetch<{ note: WorkspaceNote }>(`/api/workspace/notes/${editingNoteId}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: noteTitle, content: noteContent, tags: parsedTags }),
        });
        setNotes((prev) => prev.map((n) => (n.id === editingNoteId ? res.note : n)));
        setEditingNoteId(null);
        onNotify('Note updated.');
      } else {
        const res = await apiFetch<{ note: WorkspaceNote }>('/api/workspace/notes', {
          method: 'POST',
          body: JSON.stringify({ title: noteTitle, content: noteContent, tags: parsedTags }),
        });
        setNotes((prev) => [res.note, ...prev]);
        onNotify('Note saved to Personal Library.');
      }
      setNoteTitle('');
      setNoteTags('');
      setNoteContent('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save note.', 'error');
    }
  };

  const handleDeleteNote = async (id: string) => {
    try {
      await apiFetch(`/api/workspace/notes/${id}`, { method: 'DELETE' });
      setNotes((prev) => prev.filter((n) => n.id !== id));
      if (editingNoteId === id) {
        setEditingNoteId(null);
        setNoteTitle('');
        setNoteTags('');
        setNoteContent('');
      }
      onNotify('Note deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete note.', 'error');
    }
  };

  // Projects Handlers
  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ project: WorkspaceProject }>('/api/workspace/projects', {
        method: 'POST',
        body: JSON.stringify({ name: projectName, description: projectDesc, tasks: [] }),
      });
      setProjects((prev) => [res.project, ...prev]);
      setProjectName('');
      setProjectDesc('');
      onNotify('Project created.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create project.', 'error');
    }
  };

  const handleAddTask = async (project: WorkspaceProject) => {
    const title = (taskInputs[project.id] || '').trim();
    if (!title) return;
    try {
      const nextTasks = [...project.tasks, { id: `tsk_${Date.now()}`, title, done: false }];
      const res = await apiFetch<{ project: WorkspaceProject }>(`/api/workspace/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ tasks: nextTasks }),
      });
      setProjects((prev) => prev.map((p) => (p.id === project.id ? res.project : p)));
      setTaskInputs((prev) => ({ ...prev, [project.id]: '' }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add task.', 'error');
    }
  };

  const handleToggleTask = async (project: WorkspaceProject, taskId: string) => {
    try {
      const nextTasks = project.tasks.map((t) => (t.id === taskId ? { ...t, done: !t.done } : t));
      const res = await apiFetch<{ project: WorkspaceProject }>(`/api/workspace/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ tasks: nextTasks }),
      });
      setProjects((prev) => prev.map((p) => (p.id === project.id ? res.project : p)));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update task.', 'error');
    }
  };

  const handleDeleteProject = async (id: string) => {
    try {
      await apiFetch(`/api/workspace/projects/${id}`, { method: 'DELETE' });
      setProjects((prev) => prev.filter((p) => p.id !== id));
      onNotify('Project removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not remove project.', 'error');
    }
  };

  // Team Workspace Handlers
  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ workspace: TeamWorkspace }>('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify({ name: wsName, description: wsDesc }),
      });
      setWorkspaces((prev) => [res.workspace, ...prev]);
      setWsName('');
      setWsDesc('');
      onNotify('Team workspace created.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create workspace.', 'error');
    }
  };

  const handleInviteMember = async (workspaceId: string) => {
    const email = (memberEmailByWs[workspaceId] || '').trim();
    const role = memberRoleByWs[workspaceId] || 'editor';
    if (!email) return;
    try {
      const res = await apiFetch<{ workspace: TeamWorkspace }>(`/api/workspaces/${workspaceId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email, role }),
      });
      setWorkspaces((prev) => prev.map((w) => (w.id === workspaceId ? res.workspace : w)));
      setMemberEmailByWs((prev) => ({ ...prev, [workspaceId]: '' }));
      onNotify(`Added ${email} to workspace.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not invite member.', 'error');
    }
  };

  const handleDeleteWorkspace = async (id: string) => {
    try {
      await apiFetch(`/api/workspaces/${id}`, { method: 'DELETE' });
      setWorkspaces((prev) => prev.filter((w) => w.id !== id));
      onNotify('Workspace deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete workspace.', 'error');
    }
  };

  // Developer API Key Handlers
  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ apiKey: DeveloperApiKey; rawKey: string }>('/api/developer/keys', {
        method: 'POST',
        body: JSON.stringify({ name: apiKeyName }),
      });
      setApiKeys((prev) => [res.apiKey, ...prev]);
      setNewApiKeyRaw(res.rawKey);
      setCopiedKey(false);
      setApiKeyName('');
      onNotify('Developer API key issued. Copy it now before leaving this view.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create API key.', 'error');
    }
  };

  const handleRevokeApiKey = async (id: string) => {
    try {
      await apiFetch(`/api/developer/keys/${id}`, { method: 'DELETE' });
      setApiKeys((prev) => prev.filter((k) => k.id !== id));
      onNotify('API key revoked.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to revoke API key.', 'error');
    }
  };

  const handleCopyRawKey = async () => {
    if (!newApiKeyRaw) return;
    try {
      await navigator.clipboard.writeText(newApiKeyRaw);
      setCopiedKey(true);
      onNotify('API key copied to clipboard.');
    } catch {
      onNotify('Copy blocked by browser. Please highlight and copy the key manually.', 'error');
    }
  };

  // Support Ticket Handler
  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ ticket: SupportTicket }>('/api/support', {
        method: 'POST',
        body: JSON.stringify({
          subject: ticketSubject,
          category: ticketCategory,
          message: ticketMessage,
        }),
      });
      setTickets((prev) => [res.ticket, ...prev]);
      setTicketSubject('');
      setTicketMessage('');
      onNotify('Support ticket submitted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send ticket.', 'error');
    }
  };

  const savedConvs = conversations.filter((c) => c.isSaved);
  const usagePct = plan
    ? Math.min(100, Math.round((monthlyUsage / Math.max(1, plan.monthlyMessageLimit)) * 100))
    : 0;

  return (
    <div className="h-full overflow-y-auto bg-[#FFFDF9] px-4 py-6 sm:px-6 dark:bg-[#211B1B]">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Summary with Profile Picture */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DFD2C1] pb-5 dark:border-[#42352F]">
          <div className="flex items-center gap-4">
            <div className="relative">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={user.fullName}
                  className="h-16 w-16 rounded-2xl border border-[#D8B77C]/65 object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[#D8B77C]/50 bg-[#F3E9DC] text-xl font-semibold text-[#846128] font-display dark:bg-[#302626] dark:text-[#E8CEA0]">
                  {user.fullName.trim().charAt(0).toUpperCase() || 'G'}
                </div>
              )}
              <label
                title="Upload profile picture"
                className="btn-champagne absolute -right-1.5 -bottom-1.5 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full shadow-md"
              >
                <Camera className="h-3.5 w-3.5" />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  disabled={savingAvatar}
                  onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
                />
              </label>
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
                  Private Dashboard
                </p>
                {user.role !== 'user' && (
                  <span className="text-[11px] font-semibold uppercase text-[#805D68] dark:text-[#E5C9D2]">
                    · {user.role}
                  </span>
                )}
              </div>
              <h1 className="mt-0.5 text-2xl font-semibold text-[#211B1B] sm:text-3xl font-display dark:text-[#F3E9DC]">
                {user.fullName}
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#705D54] dark:text-[#A99B8F]">
                <span>
                  {user.email} · {user.countryCode} {user.phoneNumber} ·{' '}
                  <span className="capitalize">{user.accountType}</span>
                </span>
                {avatarUrl && (
                  <button
                    type="button"
                    disabled={savingAvatar}
                    onClick={handleRemoveAvatar}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#805D68] hover:underline dark:text-[#E5C9D2]"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Remove photo</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('plans')}
              className="btn-champagne rounded-xl px-4 py-2 text-xs font-semibold"
            >
              Manage Plan ({plan?.name || user.planId})
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('admin')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-4 py-2 text-xs font-semibold text-[#211B1B] transition hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
            >
              <Shield className="h-3.5 w-3.5 text-[#846128] dark:text-[#D8B77C]" />
              <span>{user.role === 'staff' ? 'Staff Console' : 'Admin Access'}</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="surface-blush inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition hover:opacity-90"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Usage KPI Row */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="surface-porcelain rounded-2xl p-4 tabular-nums">
            <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">Monthly AI Requests</p>
            <p className="mt-1 text-2xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
              {monthlyUsage} / {plan?.monthlyMessageLimit.toLocaleString() || '60'}
            </p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#F3E9DC] dark:bg-[#211B1B]">
              <div className="h-full rounded-full bg-[#D8B77C]" style={{ width: `${usagePct}%` }} />
            </div>
          </div>

          <div className="surface-porcelain rounded-2xl p-4 tabular-nums">
            <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">Saved Conversations</p>
            <p className="mt-1 text-2xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
              {savedConvs.length}
            </p>
            <p className="mt-1 text-[11px] text-[#42352F] dark:text-[#D9CCBE]">
              Total threads: {conversations.length} · Uploads: {files.length}
            </p>
          </div>

          <div className="surface-porcelain rounded-2xl p-4 tabular-nums">
            <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">Notes &amp; Projects</p>
            <p className="mt-1 text-2xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
              {notes.length} / {projects.length}
            </p>
            <p className="mt-1 text-[11px] text-[#42352F] dark:text-[#D9CCBE]">
              Personal workspace items
            </p>
          </div>

          <div className="surface-porcelain rounded-2xl p-4 tabular-nums">
            <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">Workspaces &amp; API Keys</p>
            <p className="mt-1 text-2xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
              {workspaces.length} / {apiKeys.length}
            </p>
            <p className="mt-1 text-[11px] text-[#42352F] dark:text-[#D9CCBE]">
              Learning topics mastered: {learningProgress.length}
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Account dashboard sections"
          className="flex flex-wrap gap-2 border-b border-[#DFD2C1] pb-3 dark:border-[#42352F]"
        >
          {(
            [
              { id: 'profile', label: 'Profile & Privacy', icon: UserIcon },
              { id: 'library', label: 'Personal Library', icon: NotebookPen },
              { id: 'business', label: 'Business & API', icon: Building2 },
              { id: 'support', label: 'Support', icon: LifeBuoy },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                  active
                    ? 'btn-champagne'
                    : 'border border-[#DFD2C1] bg-[#FFFDF9] text-[#42352F] hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#D9CCBE]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* SECTION 1: PROFILE & PRIVACY */}
        {section === 'profile' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              <form
                onSubmit={handleSaveProfile}
                className="surface-porcelain space-y-4 rounded-3xl p-6 lg:col-span-7"
              >
                <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                  Profile &amp; International Contact
                </h2>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                      Full Name
                    </label>
                    <input
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                      Preferred Language
                    </label>
                    <select
                      value={preferredLanguage}
                      onChange={(e) => setPreferredLanguage(e.target.value)}
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    >
                      <option value="English">English</option>
                      <option value="Kiswahili">Kiswahili</option>
                      <option value="French">French</option>
                      <option value="Arabic">Arabic</option>
                      <option value="Spanish">Spanish</option>
                      <option value="German">German</option>
                      <option value="Portuguese">Portuguese</option>
                      <option value="Mandarin">Mandarin</option>
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                      Country Code
                    </label>
                    <select
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={`${c.iso}-${c.code}`} value={c.code}>
                          {c.country} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                      Phone Number
                    </label>
                    <input
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm font-mono text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                      Account Type
                    </label>
                    <select
                      value={accountType}
                      onChange={(e) => setAccountType(e.target.value as AccountType)}
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    >
                      <option value="individual">Individual</option>
                      <option value="student">Student</option>
                      <option value="professional">Professional</option>
                      <option value="creator">Creator</option>
                      <option value="business">Business</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                      Organization / Institution
                    </label>
                    <input
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                    Bio / Focus
                  </label>
                  <textarea
                    rows={2}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Tell GENIUS AI about your goals or industry..."
                    className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  />
                </div>

                <button
                  type="submit"
                  className="btn-champagne inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold"
                >
                  <Save className="h-4 w-4" />
                  <span>Save Profile Changes</span>
                </button>
              </form>

              <div className="space-y-6 lg:col-span-5">
                <form
                  onSubmit={handleChangePassword}
                  className="surface-porcelain space-y-3 rounded-3xl p-6"
                >
                  <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                    Update Password
                  </h2>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                    className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min 8 chars)"
                    className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  />
                  <button
                    type="submit"
                    className="btn-obsidian w-full rounded-xl py-2.5 text-xs font-semibold"
                  >
                    Update Password
                  </button>
                </form>

                {/* Privacy & Data Rights */}
                <div className="surface-porcelain space-y-4 rounded-3xl p-6">
                  <div>
                    <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                      Privacy &amp; Data Rights
                    </h2>
                    <p className="mt-1 text-xs text-[#705D54] dark:text-[#A99B8F]">
                      Export a full JSON archive of your account, conversations, notes, projects, and activity, or permanently erase your account.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={exportingArchive}
                    onClick={handleExportArchive}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-4 py-2.5 text-xs font-semibold text-[#211B1B] transition hover:border-[#D8B77C] disabled:opacity-60 dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  >
                    <Download className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                    <span>
                      {exportingArchive
                        ? 'Preparing Archive...'
                        : 'Download My Data Archive (JSON)'}
                    </span>
                  </button>

                  <form
                    onSubmit={handleDeleteAccount}
                    className="space-y-2.5 rounded-2xl border border-[#805D68]/35 bg-[#F7E8EB]/45 p-4 dark:border-[#805D68]/50 dark:bg-[#211B1B]"
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#805D68] dark:text-[#E5C9D2]">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>Permanent Account Deletion</span>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[#42352F] dark:text-[#D9CCBE]">
                      This immediately removes your user profile, conversations, notes, projects, API keys, and owned workspaces. This cannot be undone.
                    </p>
                    <input
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder='Type "DELETE" to confirm'
                      aria-label="Type DELETE to confirm account deletion"
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#805D68] focus:outline-none dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                    />
                    <input
                      type="password"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      placeholder="Current password (optional for Google accounts)"
                      aria-label="Password confirmation for deletion"
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#805D68] focus:outline-none dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                    />
                    <button
                      type="submit"
                      disabled={deletingAccount || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                      className="w-full rounded-xl border border-[#805D68]/60 bg-[#805D68] px-4 py-2 text-xs font-semibold text-[#FFFDF9] transition hover:opacity-95 disabled:opacity-45"
                    >
                      {deletingAccount ? 'Deleting Account...' : 'Permanently Delete My Account'}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 2: PERSONAL LIBRARY */}
        {section === 'library' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Saved Conversations & Uploads */}
              <div className="surface-porcelain rounded-3xl p-6 lg:col-span-5">
                <div className="flex items-center gap-2">
                  <Bookmark className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                  <h2 className="text-base font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                    Saved Conversations &amp; Uploads
                  </h2>
                </div>
                <div className="mt-3 space-y-2">
                  {savedConvs.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectConversation(c.id)}
                      className="flex w-full items-center justify-between rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-left text-xs hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B]"
                    >
                      <span className="truncate font-medium text-[#211B1B] dark:text-[#F3E9DC]">
                        {c.title}
                      </span>
                      <span className="shrink-0 text-[11px] text-[#846128] dark:text-[#E8CEA0]">
                        Open
                      </span>
                    </button>
                  ))}
                  {savedConvs.length === 0 && (
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      No saved conversations yet. Star or bookmark a chat thread to pin it here.
                    </p>
                  )}
                </div>

                <div className="mt-5 border-t border-[#DFD2C1] pt-4 dark:border-[#42352F]">
                  <p className="mb-2 text-xs font-semibold text-[#42352F] dark:text-[#D9CCBE]">
                    Uploaded Files ({files.length})
                  </p>
                  {files.length === 0 ? (
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      No documents, PDFs, or images uploaded yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {files.slice(0, 8).map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between text-xs text-[#42352F] dark:text-[#D9CCBE]"
                        >
                          <span className="flex items-center gap-1.5 truncate">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-[#846128] dark:text-[#D8B77C]" />
                            <span className="truncate">{f.name}</span>
                          </span>
                          <span className="shrink-0 tabular-nums">{formatBytes(f.sizeBytes)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Workspace Notes CRUD */}
              <div className="surface-porcelain rounded-3xl p-6 lg:col-span-7">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <NotebookPen className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                    <h2 className="text-base font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                      Workspace Notes
                    </h2>
                  </div>
                  {editingNoteId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(null);
                        setNoteTitle('');
                        setNoteTags('');
                        setNoteContent('');
                      }}
                      className="text-xs font-medium text-[#805D68] hover:underline dark:text-[#E5C9D2]"
                    >
                      Cancel edit
                    </button>
                  )}
                </div>

                <form onSubmit={handleSaveNote} className="mt-3 space-y-2.5">
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <input
                      required
                      value={noteTitle}
                      onChange={(e) => setNoteTitle(e.target.value)}
                      placeholder="Note title"
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    />
                    <input
                      value={noteTags}
                      onChange={(e) => setNoteTags(e.target.value)}
                      placeholder="Tags (comma-separated, e.g. research, draft)"
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    />
                  </div>
                  <textarea
                    required
                    rows={3}
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder="Capture ideas, study summaries, or AI studio drafts..."
                    className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  />
                  <button
                    type="submit"
                    className="btn-champagne inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{editingNoteId ? 'Update Note' : 'Save Note'}</span>
                  </button>
                </form>

                <div className="mt-4 space-y-2.5">
                  {notes.length === 0 ? (
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      No personal notes yet. Save insights from AI Tools or write your first note above.
                    </p>
                  ) : (
                    notes.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-3.5 text-xs dark:border-[#42352F] dark:bg-[#211B1B]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">{n.title}</p>
                            {n.tags.length > 0 && (
                              <p className="mt-0.5 text-[11px] text-[#846128] dark:text-[#E8CEA0]">
                                {n.tags.map((t) => `#${t}`).join(' ')}
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(n.id);
                                setNoteTitle(n.title);
                                setNoteTags(n.tags.join(', '));
                                setNoteContent(n.content);
                              }}
                              className="text-[11px] font-medium text-[#846128] hover:underline dark:text-[#E8CEA0]"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteNote(n.id)}
                              aria-label={`Delete note ${n.title}`}
                              className="text-[#805D68] hover:opacity-80 dark:text-[#E5C9D2]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap text-[#42352F] dark:text-[#D9CCBE]">
                          {n.content.length > 320 ? `${n.content.slice(0, 320)}...` : n.content}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Projects & Task Checklists + Learning Centre Progress */}
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="surface-porcelain rounded-3xl p-6 lg:col-span-7">
                <div className="flex items-center gap-2">
                  <FolderKanban className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                  <h2 className="text-base font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                    Projects &amp; Task Checklists
                  </h2>
                </div>

                <form onSubmit={handleCreateProject} className="mt-3 grid gap-2.5 sm:grid-cols-12">
                  <input
                    required
                    value={projectName}
                    onChange={(e) => setProjectName(e.target.value)}
                    placeholder="New project name (e.g. Q2 Launch Plan)"
                    className="sm:col-span-5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  />
                  <input
                    value={projectDesc}
                    onChange={(e) => setProjectDesc(e.target.value)}
                    placeholder="Short goal or deliverable"
                    className="sm:col-span-5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                  />
                  <button
                    type="submit"
                    className="btn-obsidian sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </form>

                <div className="mt-4 space-y-3">
                  {projects.length === 0 ? (
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      No projects created yet. Add a project above to organize milestones and tasks.
                    </p>
                  ) : (
                    projects.map((p) => {
                      const doneCount = p.tasks.filter((t) => t.done).length;
                      return (
                        <div
                          key={p.id}
                          className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 text-xs dark:border-[#42352F] dark:bg-[#211B1B]"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                                {p.name}{' '}
                                <span className="ml-1 font-normal text-[#705D54] tabular-nums dark:text-[#A99B8F]">
                                  ({doneCount}/{p.tasks.length} done)
                                </span>
                              </p>
                              {p.description && (
                                <p className="mt-0.5 text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                                  {p.description}
                                </p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteProject(p.id)}
                              aria-label={`Delete project ${p.name}`}
                              className="text-[#805D68] hover:opacity-80 dark:text-[#E5C9D2]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="mt-3 space-y-1.5">
                            {p.tasks.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => handleToggleTask(p, t.id)}
                                className="flex w-full items-center gap-2 text-left text-xs text-[#42352F] hover:text-[#211B1B] dark:text-[#D9CCBE] dark:hover:text-[#F3E9DC]"
                              >
                                {t.done ? (
                                  <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[#846128] dark:text-[#D8B77C]" />
                                ) : (
                                  <Square className="h-3.5 w-3.5 shrink-0 text-[#705D54] dark:text-[#A99B8F]" />
                                )}
                                <span className={t.done ? 'line-through opacity-65' : ''}>
                                  {t.title}
                                </span>
                              </button>
                            ))}
                          </div>

                          <div className="mt-3 flex gap-2">
                            <input
                              value={taskInputs[p.id] || ''}
                              onChange={(e) =>
                                setTaskInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddTask(p);
                                }
                              }}
                              placeholder="Add task item..."
                              className="flex-1 rounded-xl border border-[#DFD2C1] bg-[#F3E9DC]/50 px-3 py-1.5 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                            />
                            <button
                              type="button"
                              onClick={() => handleAddTask(p)}
                              className="rounded-xl border border-[#D8B77C]/55 px-3 py-1.5 text-xs font-semibold text-[#846128] hover:bg-[#F3E9DC] dark:text-[#E8CEA0] dark:hover:bg-[#302626]"
                            >
                              Add Task
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Learning Centre Progress */}
              <div className="surface-porcelain rounded-3xl p-6 lg:col-span-5">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                  <h2 className="text-base font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                    Learning Centre Mastery
                  </h2>
                </div>
                <p className="mt-1 text-xs text-[#705D54] dark:text-[#A99B8F]">
                  Scores from interactive quizzes completed in the Learning Centre studio.
                </p>

                <div className="mt-4 space-y-2.5">
                  {learningProgress.length === 0 ? (
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      No quiz attempts recorded yet. Open AI Tools → Learning Centre to generate a practice quiz.
                    </p>
                  ) : (
                    learningProgress.map((lp) => {
                      const cumulativePct = Math.round(
                        (lp.correctAnswers / Math.max(1, lp.totalQuestions)) * 100
                      );
                      return (
                        <div
                          key={lp.id}
                          className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-3.5 text-xs tabular-nums dark:border-[#42352F] dark:bg-[#211B1B]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                              {lp.topic}
                            </span>
                            <span className="font-semibold text-[#846128] dark:text-[#E8CEA0]">
                              Last: {lp.lastScorePct}%
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                            {lp.level} · {lp.quizzesTaken} quiz{lp.quizzesTaken === 1 ? '' : 'zes'} · Cumulative {cumulativePct}% ({lp.correctAnswers}/{lp.totalQuestions})
                          </p>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 3: BUSINESS & DEVELOPER API */}
        {section === 'business' && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Team Workspaces */}
            <div className="surface-porcelain rounded-3xl p-6 lg:col-span-6">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                  Team Workspaces
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#705D54] dark:text-[#A99B8F]">
                Organize collaborative teams and invite colleagues by email.
              </p>

              <form onSubmit={handleCreateWorkspace} className="mt-4 space-y-2.5">
                <input
                  required
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  placeholder="Workspace name (e.g. Product Strategy Team)"
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                />
                <input
                  value={wsDesc}
                  onChange={(e) => setWsDesc(e.target.value)}
                  placeholder="Purpose or department description"
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                />
                <button
                  type="submit"
                  className="btn-champagne inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create Team Workspace</span>
                </button>
              </form>

              <div className="mt-5 space-y-3">
                {workspaces.length === 0 ? (
                  <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                    No team workspaces yet. Create one above to collaborate across accounts.
                  </p>
                ) : (
                  workspaces.map((ws) => (
                    <div
                      key={ws.id}
                      className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 text-xs dark:border-[#42352F] dark:bg-[#211B1B]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                            {ws.name}
                          </p>
                          {ws.description && (
                            <p className="mt-0.5 text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                              {ws.description}
                            </p>
                          )}
                        </div>
                        {ws.ownerId === user.id && (
                          <button
                            type="button"
                            onClick={() => handleDeleteWorkspace(ws.id)}
                            aria-label={`Delete workspace ${ws.name}`}
                            className="text-[#805D68] hover:opacity-80 dark:text-[#E5C9D2]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="mt-2.5 space-y-1">
                        {ws.members.map((m) => (
                          <div
                            key={m.email}
                            className="flex items-center justify-between text-[11px] text-[#42352F] dark:text-[#D9CCBE]"
                          >
                            <span>{m.email}</span>
                            <span className="capitalize font-semibold text-[#846128] dark:text-[#E8CEA0]">
                              {m.role}
                            </span>
                          </div>
                        ))}
                      </div>

                      {ws.ownerId === user.id && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <input
                            type="email"
                            value={memberEmailByWs[ws.id] || ''}
                            onChange={(e) =>
                              setMemberEmailByWs((prev) => ({ ...prev, [ws.id]: e.target.value }))
                            }
                            placeholder="Colleague email"
                            className="min-w-[160px] flex-1 rounded-xl border border-[#DFD2C1] bg-[#F3E9DC]/50 px-3 py-1.5 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                          />
                          <select
                            value={memberRoleByWs[ws.id] || 'editor'}
                            onChange={(e) =>
                              setMemberRoleByWs((prev) => ({
                                ...prev,
                                [ws.id]: e.target.value as 'editor' | 'viewer',
                              }))
                            }
                            className="rounded-xl border border-[#DFD2C1] bg-[#F3E9DC]/50 px-2.5 py-1.5 text-xs text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                          >
                            <option value="editor">Editor</option>
                            <option value="viewer">Viewer</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => handleInviteMember(ws.id)}
                            className="rounded-xl border border-[#D8B77C]/55 px-3 py-1.5 text-xs font-semibold text-[#846128] hover:bg-[#F3E9DC] dark:text-[#E8CEA0] dark:hover:bg-[#302626]"
                          >
                            Invite
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Developer API Keys */}
            <div className="surface-porcelain rounded-3xl p-6 lg:col-span-6">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#846128] dark:text-[#D8B77C]" />
                <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                  Developer API Keys
                </h2>
              </div>
              <p className="mt-1 text-xs text-[#705D54] dark:text-[#A99B8F]">
                Authenticate external scripts or enterprise integrations against GENIUS AI&apos;s REST endpoint. Keys are SHA-256 hashed on the server.
              </p>

              <form onSubmit={handleCreateApiKey} className="mt-4 flex gap-2">
                <input
                  required
                  value={apiKeyName}
                  onChange={(e) => setApiKeyName(e.target.value)}
                  placeholder="Key label (e.g. CRM Integration)"
                  className="flex-1 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                />
                <button
                  type="submit"
                  className="btn-obsidian inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Issue Key</span>
                </button>
              </form>

              {newApiKeyRaw && (
                <div className="mt-3 rounded-2xl border border-[#D8B77C] bg-[#F3E9DC]/75 p-3.5 text-xs dark:bg-[#211B1B]">
                  <p className="font-semibold text-[#846128] dark:text-[#E8CEA0]">
                    Copy your new API key now — it will not be shown again:
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <code className="flex-1 overflow-x-auto rounded-lg bg-[#FFFDF9] px-2.5 py-1.5 font-mono text-[11px] text-[#211B1B] dark:bg-[#302626] dark:text-[#F3E9DC]">
                      {newApiKeyRaw}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyRawKey}
                      className="btn-champagne inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold"
                    >
                      {copiedKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="mt-4 space-y-2.5">
                {apiKeys.length === 0 ? (
                  <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                    No active API keys issued yet.
                  </p>
                ) : (
                  apiKeys.map((k) => (
                    <div
                      key={k.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2.5 text-xs dark:border-[#42352F] dark:bg-[#211B1B]"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">{k.name}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                          {k.keyPrefix} ·{' '}
                          {k.lastUsedAt
                            ? `Used ${new Date(k.lastUsedAt).toLocaleDateString()}`
                            : 'Never used'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRevokeApiKey(k.id)}
                        className="rounded-lg border border-[#805D68]/45 px-2.5 py-1 text-[11px] font-semibold text-[#805D68] hover:bg-[#F7E8EB] dark:text-[#E5C9D2] dark:hover:bg-[#302626]"
                      >
                        Revoke
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="mt-4 rounded-2xl border border-[#DFD2C1] bg-[#211B1B] p-3.5 text-[11px] text-[#F3E9DC] dark:border-[#42352F]">
                <p className="mb-1.5 font-semibold text-[#D8B77C]">Quick REST API Example</p>
                <pre className="overflow-x-auto font-mono leading-relaxed text-[#E8CEA0]">
                  {`curl -X POST ${typeof window !== 'undefined' ? window.location.origin : ''}/api/v1/chat \\
  -H "Authorization: Bearer sk_genius_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"prompt":"Summarize East Africa fintech trends","mode":"research"}'`}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* SECTION 4: SUPPORT */}
        {section === 'support' && (
          <div className="surface-porcelain rounded-3xl p-6">
            <div className="flex items-center gap-2 border-b border-[#DFD2C1] pb-3 dark:border-[#42352F]">
              <LifeBuoy className="h-5 w-5 text-[#846128] dark:text-[#D8B77C]" />
              <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                Customer Support &amp; Requests
              </h2>
            </div>

            <div className="mt-4 grid gap-6 lg:grid-cols-12">
              <form onSubmit={handleCreateTicket} className="space-y-3 lg:col-span-5">
                <input
                  required
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Subject (e.g. M-Pesa billing inquiry)"
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                />
                <select
                  value={ticketCategory}
                  onChange={(e) =>
                    setTicketCategory(e.target.value as 'general' | 'billing' | 'technical')
                  }
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                >
                  <option value="general">General Assistance</option>
                  <option value="billing">Billing &amp; M-Pesa</option>
                  <option value="technical">Technical Support</option>
                </select>
                <textarea
                  required
                  rows={3}
                  value={ticketMessage}
                  onChange={(e) => setTicketMessage(e.target.value)}
                  placeholder="Describe how our team can help..."
                  className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                />
                <button type="submit" className="btn-obsidian rounded-xl px-4 py-2 text-xs font-semibold">
                  Submit Support Ticket
                </button>
              </form>

              <div className="space-y-2.5 lg:col-span-7">
                {tickets.length === 0 ? (
                  <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                    You have no open support tickets.
                  </p>
                ) : (
                  tickets.map((t) => (
                    <div
                      key={t.id}
                      className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-3.5 text-xs dark:border-[#42352F] dark:bg-[#211B1B]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                          {t.subject}
                        </span>
                        <span className="capitalize font-semibold text-[#846128] dark:text-[#E8CEA0]">
                          {t.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="mt-1 text-[#42352F] dark:text-[#D9CCBE]">{t.message}</p>
                      {t.adminReply && (
                        <div className="mt-2 rounded-xl border border-[#DFD2C1] bg-[#F3E9DC] p-2.5 text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]">
                          <strong>Support Reply:</strong> {t.adminReply}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
