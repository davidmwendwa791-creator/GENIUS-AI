import {
  Activity,
  Building2,
  CheckCircle2,
  CreditCard,
  DatabaseBackup,
  Download,
  Flag,
  KeyRound,
  LifeBuoy,
  Lock,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { AdminRefunds } from './AdminRefunds.tsx';
import { useEffect, useMemo, useState } from 'react';
import { apiFetch, getAuthToken } from '../lib/api.ts';
import type {
  AiUsageLog,
  ContentReport,
  IntegrationStatus,
  MpesaPayment,
  PlanId,
  PlatformSettings,
  SecurityAuditEvent,
  StaffPermissions,
  SubscriptionPlan,
  SupportTicket,
  SystemMetrics,
  UserProfile,
  UserRole,
} from '../types/genius.ts';

interface RevenueBreakdownRow {
  planId: string;
  planName: string;
  paymentCount: number;
  revenueKes: number;
}

interface AdminOverviewData {
  stats: {
    totalUsers: number;
    businessAccounts: number;
    activePaidSubscriptions: number;
    pendingMpesaCount: number;
    totalRevenueKes: number;
    totalAiRequests: number;
    openTicketsCount: number;
  };
  systemMetrics?: SystemMetrics;
  revenueBreakdown: RevenueBreakdownRow[];
  effectivePermissions: StaffPermissions;
  users: UserProfile[];
  plans: SubscriptionPlan[];
  payments: MpesaPayment[];
  usageLogs: AiUsageLog[];
  tickets: SupportTicket[];
  reports?: ContentReport[];
  securityEvents: SecurityAuditEvent[];
  settings: PlatformSettings;
  integrations: IntegrationStatus;
}

type AdminTab =
  | 'overview'
  | 'users'
  | 'plans'
  | 'payments'
  | 'usage'
  | 'support'
  | 'settings';

interface AdminDashboardProps {
  user: UserProfile | null;
  onOpenAuth: () => void;
  onUserUpdated: (user: UserProfile) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

const DEFAULT_STAFF_PERMS: StaffPermissions = {
  canManageUsers: false,
  canManagePlans: false,
  canVerifyPayments: true,
  canManageSupport: true,
  canManageSettings: false,
};

export function AdminDashboard({
  user,
  onOpenAuth,
  onUserUpdated,
  onNotify,
}: AdminDashboardProps) {
  const [claimStatus, setClaimStatus] = useState<{
    adminPasscodeEnvConfigured: boolean;
    adminClaimed: boolean;
  } | null>(null);
  const [passcode, setPasscode] = useState('');
  const [claiming, setClaiming] = useState(false);

  const [tab, setTab] = useState<AdminTab>('overview');
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});
  const [paymentNotes, setPaymentNotes] = useState<Record<string, string>>({});
  const [editingPlans, setEditingPlans] = useState<Record<string, SubscriptionPlan>>({});
  const [settingsDraft, setSettingsDraft] = useState<PlatformSettings | null>(null);

  const loadOverview = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<AdminOverviewData>('/api/admin/overview');
      setData(res);
      setSettingsDraft(res.settings);
      const planMap: Record<string, SubscriptionPlan> = {};
      res.plans.forEach((p) => {
        planMap[p.id] = { ...p };
      });
      setEditingPlans(planMap);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load console overview.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    if (user.role === 'admin' || user.role === 'staff') {
      loadOverview();
    } else {
      apiFetch<{ adminPasscodeEnvConfigured: boolean; adminClaimed: boolean }>(
        '/api/admin/claim-status'
      )
        .then(setClaimStatus)
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setClaiming(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/admin/claim', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      onUserUpdated(res.user);
      setPasscode('');
      onNotify('Administrator access verified.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Admin verification failed.', 'error');
    } finally {
      setClaiming(false);
    }
  };

  const filteredUsers = useMemo(() => {
    if (!data) return [];
    const q = userSearch.trim().toLowerCase();
    if (!q) return data.users;
    return data.users.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.companyName.toLowerCase().includes(q)
    );
  }, [data, userSearch]);

  if (!user) {
    return (
      <div className="flex h-full items-center justify-center bg-[#FFFDF9] p-6 dark:bg-[#211B1B]">
        <div className="surface-porcelain max-w-md rounded-3xl p-8 text-center">
          <Lock className="mx-auto h-10 w-10 text-[#846128] dark:text-[#D8B77C]" />
          <h2 className="mt-4 text-2xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
            Protected Administration Area
          </h2>
          <p className="mt-2 text-sm text-[#42352F] dark:text-[#D9CCBE]">
            Sign in with your account first to access Staff or Global Administrator capabilities.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="btn-champagne mt-6 rounded-xl px-6 py-3 text-sm font-semibold"
          >
            Sign In to Continue
          </button>
        </div>
      </div>
    );
  }

  if (user.role !== 'admin' && user.role !== 'staff') {
    const firstRunUnclaimed =
      claimStatus && !claimStatus.adminPasscodeEnvConfigured && !claimStatus.adminClaimed;
    return (
      <div className="flex h-full items-center justify-center bg-[#FFFDF9] p-6 dark:bg-[#211B1B]">
        <form
          onSubmit={handleClaimAdmin}
          className="surface-porcelain w-full max-w-md space-y-4 rounded-3xl p-7"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#D8B77C]/35 bg-[#F3E9DC] text-[#846128] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#E8CEA0]">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
                Global Security Gate
              </p>
              <h2 className="text-xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                {firstRunUnclaimed ? 'Claim First-Run Admin Access' : 'Verify Admin Passcode'}
              </h2>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[#42352F] dark:text-[#D9CCBE]">
            {firstRunUnclaimed
              ? 'No ADMIN_PASSCODE secret is set yet. Choose a strong administrator passcode (min 8 characters) to claim ownership for this account and lock setup.'
              : 'Enter the server administrator passcode to unlock global management.'}
          </p>

          <input
            type="password"
            required
            minLength={firstRunUnclaimed ? 8 : 1}
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            placeholder={firstRunUnclaimed ? 'Create admin passcode (min 8 chars)' : 'Enter admin passcode'}
            className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2.5 text-sm text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
          />

          <button
            type="submit"
            disabled={claiming}
            className="btn-champagne w-full rounded-xl py-3 text-sm font-semibold disabled:opacity-60"
          >
            {claiming
              ? 'Verifying...'
              : firstRunUnclaimed
                ? 'Claim & Lock Admin Access'
                : 'Unlock Admin Console'}
          </button>
        </form>
      </div>
    );
  }

  const handleUpdateUser = async (
    targetId: string,
    patch: {
      planId?: PlanId;
      planStatus?: 'active' | 'pending' | 'suspended';
      role?: UserRole;
      staffPermissions?: StaffPermissions;
    }
  ) => {
    try {
      await apiFetch(`/api/admin/users/${targetId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadOverview();
      onNotify('User account updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const handleSavePlan = async (planId: string) => {
    const plan = editingPlans[planId];
    if (!plan) return;
    try {
      await apiFetch(`/api/admin/plans/${planId}`, {
        method: 'PATCH',
        body: JSON.stringify(plan),
      });
      await loadOverview();
      onNotify(`${plan.name} plan configuration saved.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Plan save failed.', 'error');
    }
  };

  const handleVerifyPayment = async (paymentId: string, decision: 'verified' | 'rejected') => {
    try {
      await apiFetch(`/api/admin/payments/${paymentId}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          adminNote: paymentNotes[paymentId] || '',
        }),
      });
      await loadOverview();
      onNotify(
        decision === 'verified'
          ? 'M-Pesa payment verified, receipt generated, and plan activated.'
          : 'M-Pesa payment marked as rejected.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Verification failed.', 'error');
    }
  };

  const handleTicketUpdate = async (
    ticketId: string,
    status: 'open' | 'in_progress' | 'resolved'
  ) => {
    try {
      await apiFetch(`/api/admin/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          adminReply: ticketReplies[ticketId] ?? '',
        }),
      });
      await loadOverview();
      onNotify('Support ticket updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ticket update failed.', 'error');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsDraft) return;
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(settingsDraft),
      });
      await loadOverview();
      onNotify('Platform settings updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    }
  };

  const handleCreateSnapshot = async () => {
    try {
      const res = await apiFetch<{ backup: { fileName: string; sizeBytes: number } }>(
        '/api/admin/backup',
        { method: 'POST' }
      );
      await loadOverview();
      onNotify(`Backup snapshot created: ${res.backup.fileName}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup snapshot failed.', 'error');
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const token = getAuthToken();
      const resp = await fetch('/api/admin/backup/download', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) throw new Error('Could not download backup.');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `genius-ai-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Redacted database backup downloaded.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup download failed.', 'error');
    }
  };

  const handleUpdateReport = async (reportId: string, status: 'reviewed' | 'resolved') => {
    try {
      await apiFetch(`/api/admin/reports/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadOverview();
      onNotify(`Trust & Safety report marked ${status}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Report update failed.', 'error');
    }
  };

  const perms: StaffPermissions = data?.effectivePermissions || {
    canManageUsers: user.role === 'admin',
    canManagePlans: user.role === 'admin',
    canVerifyPayments: user.role === 'admin',
    canManageSupport: user.role === 'admin',
    canManageSettings: user.role === 'admin',
  };

  const TABS: Array<{ id: AdminTab; label: string; icon: typeof Activity; visible: boolean }> = [
    { id: 'overview', label: 'Overview & Revenue', icon: Activity, visible: true },
    { id: 'users', label: 'Users & Staff', icon: Users, visible: perms.canManageUsers },
    { id: 'plans', label: 'Subscriptions', icon: CreditCard, visible: perms.canManagePlans },
    { id: 'payments', label: 'M-Pesa Payments', icon: CheckCircle2, visible: perms.canVerifyPayments },
    { id: 'usage', label: 'AI Usage', icon: Building2, visible: true },
    { id: 'support', label: 'Support', icon: LifeBuoy, visible: perms.canManageSupport },
    { id: 'settings', label: 'Settings & Security', icon: Settings, visible: perms.canManageSettings },
  ];

  const isFullAdmin = user.role === 'admin';

  return (
    <div className="h-full overflow-y-auto bg-[#FFFDF9] px-4 py-6 sm:px-6 dark:bg-[#211B1B]">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#DFD2C1] pb-4 dark:border-[#42352F]">
          <div>
            <p className="text-xs font-semibold text-[#846128] dark:text-[#E8CEA0]">
              {isFullAdmin ? 'Global Administration' : 'Staff Operations Console'}
            </p>
            <h1 className="mt-1 text-2xl font-semibold text-[#211B1B] sm:text-3xl font-display dark:text-[#F3E9DC]">
              GENIUS AI Executive Console
            </h1>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#42352F] dark:text-[#D9CCBE]">
            <ShieldCheck className="h-4 w-4 text-[#15803D] dark:text-[#4ADE80]" />
            <span>
              {isFullAdmin ? 'Admin' : 'Staff'}: {user.email}
            </span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {TABS.filter((t) => t.visible).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#211B1B] text-[#F3E9DC] dark:bg-[#D8B77C] dark:text-[#211B1B]'
                    : 'border border-[#DFD2C1] bg-[#FFFDF9] text-[#42352F] hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#D9CCBE]'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${
                    active ? 'text-[#D8B77C] dark:text-[#211B1B]' : 'text-[#846128] dark:text-[#D8B77C]'
                  }`}
                />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {loading && !data ? (
          <div className="py-16 text-center text-sm text-[#705D54] dark:text-[#A99B8F]">
            Loading executive metrics...
          </div>
        ) : !data ? null : (
          <>
            {tab === 'overview' && (
              <div className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="surface-porcelain rounded-2xl p-5 tabular-nums">
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      Verified Revenue (KSh)
                    </p>
                    <p className="mt-1.5 text-2xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                      KSh {data.stats.totalRevenueKes.toLocaleString('en-KE')}
                    </p>
                    <p className="mt-1 text-[11px] text-[#42352F] dark:text-[#D9CCBE]">
                      Active paid plans: {data.stats.activePaidSubscriptions}
                    </p>
                  </div>
                  <div className="surface-porcelain rounded-2xl p-5 tabular-nums">
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      Registered Accounts
                    </p>
                    <p className="mt-1.5 text-2xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                      {data.stats.totalUsers}
                    </p>
                    <p className="mt-1 text-[11px] text-[#42352F] dark:text-[#D9CCBE]">
                      Business accounts: {data.stats.businessAccounts}
                    </p>
                  </div>
                  <div className="surface-porcelain rounded-2xl p-5 tabular-nums">
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      Pending M-Pesa Codes
                    </p>
                    <p className="mt-1.5 text-2xl font-semibold text-[#846128] font-display dark:text-[#E8CEA0]">
                      {data.stats.pendingMpesaCount}
                    </p>
                    <p className="mt-1 text-[11px] text-[#42352F] dark:text-[#D9CCBE]">
                      Awaiting verification
                    </p>
                  </div>
                  <div className="surface-porcelain rounded-2xl p-5 tabular-nums">
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">Total AI Requests</p>
                    <p className="mt-1.5 text-2xl font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                      {data.stats.totalAiRequests}
                    </p>
                    <p className="mt-1 text-[11px] text-[#42352F] dark:text-[#D9CCBE]">
                      Open support tickets: {data.stats.openTicketsCount}
                    </p>
                  </div>
                </div>

                {/* Revenue Reporting Breakdown */}
                <div className="surface-porcelain rounded-3xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                      Revenue Reporting by Subscription Plan
                    </h2>
                    <span className="text-xs font-medium text-[#705D54] tabular-nums dark:text-[#A99B8F]">
                      Verified M-Pesa Ledger
                    </span>
                  </div>
                  {data.revenueBreakdown.length === 0 ? (
                    <p className="mt-4 text-xs text-[#705D54] dark:text-[#A99B8F]">
                      No verified subscription revenue recorded yet.
                    </p>
                  ) : (
                    <div className="mt-4 space-y-3">
                      {data.revenueBreakdown.map((row) => {
                        const pct = Math.max(
                          6,
                          Math.round(
                            (row.revenueKes / Math.max(1, data.stats.totalRevenueKes)) * 100
                          )
                        );
                        return (
                          <div key={row.planId} className="space-y-1.5 text-xs tabular-nums">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                                {row.planName}{' '}
                                <span className="font-normal text-[#705D54] dark:text-[#A99B8F]">
                                  · {row.paymentCount} verified payment
                                  {row.paymentCount === 1 ? '' : 's'}
                                </span>
                              </span>
                              <span className="font-semibold text-[#846128] dark:text-[#E8CEA0]">
                                KSh {row.revenueKes.toLocaleString('en-KE')}
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-[#F3E9DC] dark:bg-[#211B1B]">
                              <div
                                className="h-full rounded-full bg-[#D8B77C]"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* System Reliability & Database Backups */}
                {data.systemMetrics && (
                  <div className="surface-porcelain rounded-3xl p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                          Platform Reliability &amp; Backups
                        </h2>
                        <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                          Live server availability, rate-limiter activity, and disaster recovery snapshots
                        </p>
                      </div>
                      {isFullAdmin && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={handleCreateSnapshot}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-1.5 text-xs font-semibold text-[#211B1B] hover:border-[#D8B77C] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                          >
                            <DatabaseBackup className="h-3.5 w-3.5 text-[#846128] dark:text-[#D8B77C]" />
                            <span>Save Snapshot</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadBackup}
                            className="btn-champagne inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download Backup JSON</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 grid gap-3 text-xs tabular-nums sm:grid-cols-4">
                      <div className="rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] p-3 dark:border-[#42352F] dark:bg-[#211B1B]">
                        <span className="text-[#705D54] dark:text-[#A99B8F]">AI Availability</span>
                        <p className="mt-1 text-base font-semibold text-[#15803D] dark:text-[#4ADE80]">
                          {data.systemMetrics.availabilityPct}%
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] p-3 dark:border-[#42352F] dark:bg-[#211B1B]">
                        <span className="text-[#705D54] dark:text-[#A99B8F]">Server Uptime</span>
                        <p className="mt-1 text-base font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                          {Math.floor(data.systemMetrics.uptimeSeconds / 60)}m {data.systemMetrics.uptimeSeconds % 60}s
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] p-3 dark:border-[#42352F] dark:bg-[#211B1B]">
                        <span className="text-[#705D54] dark:text-[#A99B8F]">API Requests / Errors</span>
                        <p className="mt-1 text-base font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                          {data.systemMetrics.totalHttpRequests} / {data.systemMetrics.apiErrorCount}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] p-3 dark:border-[#42352F] dark:bg-[#211B1B]">
                        <span className="text-[#705D54] dark:text-[#A99B8F]">Rate-Limited Requests</span>
                        <p className="mt-1 text-base font-semibold text-[#846128] dark:text-[#E8CEA0]">
                          {data.systemMetrics.rateLimitedCount}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Integrations Readiness Matrix */}
                <div className="surface-porcelain rounded-3xl p-6">
                  <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                    External Integration Readiness
                  </h2>
                  <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      {
                        name: 'Google Gemini API (GEMINI_API_KEY)',
                        ready: data.integrations.geminiConfigured,
                      },
                      {
                        name: 'Safaricom Daraja STK Push (MPESA_*)',
                        ready: data.integrations.mpesaDarajaConfigured,
                      },
                      {
                        name: 'International Card / Stripe (STRIPE_SECRET_KEY)',
                        ready: data.integrations.stripeConfigured,
                      },
                      {
                        name: 'Google Sign-In OAuth (GOOGLE_CLIENT_*)',
                        ready: data.integrations.googleOAuthConfigured,
                      },
                      {
                        name: 'SMTP Recovery Email (SMTP_*)',
                        ready: data.integrations.smtpConfigured,
                      },
                      {
                        name: 'Server Admin Passcode (ADMIN_PASSCODE / Claimed)',
                        ready:
                          data.integrations.adminPasscodeEnvConfigured ||
                          data.integrations.adminClaimed,
                      },
                    ].map((item) => (
                      <div
                        key={item.name}
                        className="flex items-center justify-between rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3.5 py-2.5 dark:border-[#42352F] dark:bg-[#211B1B]"
                      >
                        <span className="font-medium text-[#211B1B] dark:text-[#F3E9DC]">
                          {item.name}
                        </span>
                        <span
                          className={`shrink-0 pl-2 font-semibold ${
                            item.ready
                              ? 'text-[#15803D] dark:text-[#4ADE80]'
                              : 'text-[#846128] dark:text-[#E8CEA0]'
                          }`}
                        >
                          {item.ready ? 'Configured' : 'Needs Env'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'users' && perms.canManageUsers && (
              <div className="surface-porcelain rounded-3xl p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                  <div>
                    <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                      Users, Staff Roles &amp; Businesses ({filteredUsers.length})
                    </h2>
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      Assign Staff permissions or manage customer subscription plans and status.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="absolute top-2.5 left-3 h-4 w-4 text-[#705D54] dark:text-[#A99B8F]" />
                    <input
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search name, email, company..."
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] py-2 pr-3 pl-9 text-xs text-[#211B1B] focus:border-[#D8B77C] focus:outline-none dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#DFD2C1] text-[#705D54] dark:border-[#42352F] dark:text-[#A99B8F]">
                        <th className="py-2 pr-3">User</th>
                        <th className="py-2 pr-3">Type / Org</th>
                        <th className="py-2 pr-3">Phone</th>
                        <th className="py-2 pr-3">Plan</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 pr-3">Role</th>
                        <th className="py-2">Staff Permissions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredUsers.map((u) => {
                        const staffPerms = u.staffPermissions || DEFAULT_STAFF_PERMS;
                        return (
                          <tr
                            key={u.id}
                            className="border-b border-[#DFD2C1]/70 align-top last:border-0 dark:border-[#42352F]/70"
                          >
                            <td className="py-3 pr-3">
                              <p className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                                {u.fullName}
                              </p>
                              <p className="text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                                {u.email}
                              </p>
                            </td>
                            <td className="py-3 pr-3 capitalize text-[#42352F] dark:text-[#D9CCBE]">
                              {u.accountType}
                              {u.companyName ? ` · ${u.companyName}` : ''}
                            </td>
                            <td className="py-3 pr-3 font-mono text-[#42352F] dark:text-[#D9CCBE]">
                              {u.countryCode} {u.phoneNumber}
                            </td>
                            <td className="py-3 pr-3">
                              <select
                                value={u.planId}
                                onChange={(e) =>
                                  handleUpdateUser(u.id, { planId: e.target.value as PlanId })
                                }
                                className="rounded-lg border border-[#DFD2C1] bg-[#FFFDF9] px-2 py-1 text-xs text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                              >
                                {data.plans.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-3 pr-3">
                              <select
                                value={u.planStatus}
                                onChange={(e) =>
                                  handleUpdateUser(u.id, {
                                    planStatus: e.target.value as 'active' | 'pending' | 'suspended',
                                  })
                                }
                                className="rounded-lg border border-[#DFD2C1] bg-[#FFFDF9] px-2 py-1 text-xs text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                              >
                                <option value="active">Active</option>
                                <option value="pending">Pending</option>
                                <option value="suspended">Suspended</option>
                              </select>
                            </td>
                            <td className="py-3 pr-3">
                              <select
                                disabled={!isFullAdmin || u.id === user.id}
                                value={u.role}
                                onChange={(e) =>
                                  handleUpdateUser(u.id, {
                                    role: e.target.value as UserRole,
                                    staffPermissions:
                                      e.target.value === 'staff'
                                        ? u.staffPermissions || DEFAULT_STAFF_PERMS
                                        : undefined,
                                  })
                                }
                                className="rounded-lg border border-[#DFD2C1] bg-[#FFFDF9] px-2 py-1 text-xs text-[#211B1B] disabled:opacity-60 dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                              >
                                <option value="user">User</option>
                                <option value="staff">Staff</option>
                                <option value="admin">Admin</option>
                              </select>
                            </td>
                            <td className="py-3">
                              {u.role === 'staff' ? (
                                <div className="flex flex-wrap gap-2">
                                  {(
                                    [
                                      { key: 'canManageUsers', label: 'Users' },
                                      { key: 'canManagePlans', label: 'Plans' },
                                      { key: 'canVerifyPayments', label: 'Payments' },
                                      { key: 'canManageSupport', label: 'Support' },
                                      { key: 'canManageSettings', label: 'Settings' },
                                    ] as Array<{ key: keyof StaffPermissions; label: string }>
                                  ).map((perm) => (
                                    <label
                                      key={perm.key}
                                      className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[#42352F] dark:text-[#D9CCBE]"
                                    >
                                      <input
                                        type="checkbox"
                                        disabled={!isFullAdmin}
                                        checked={Boolean(staffPerms[perm.key])}
                                        onChange={(e) =>
                                          handleUpdateUser(u.id, {
                                            staffPermissions: {
                                              ...staffPerms,
                                              [perm.key]: e.target.checked,
                                            },
                                          })
                                        }
                                        className="accent-[#D8B77C]"
                                      />
                                      <span>{perm.label}</span>
                                    </label>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                                  {u.role === 'admin' ? 'All permissions' : '—'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'plans' && perms.canManagePlans && (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {data.plans.map((p) => {
                  const draft = editingPlans[p.id] || p;
                  return (
                    <div key={p.id} className="surface-porcelain space-y-3 rounded-3xl p-5">
                      <div className="flex items-center justify-between">
                        <h3 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                          {p.name}
                        </h3>
                        <label className="flex items-center gap-1.5 text-xs text-[#42352F] dark:text-[#D9CCBE]">
                          <input
                            type="checkbox"
                            checked={draft.isActive}
                            onChange={(e) =>
                              setEditingPlans((prev) => ({
                                ...prev,
                                [p.id]: { ...draft, isActive: e.target.checked },
                              }))
                            }
                            className="accent-[#D8B77C]"
                          />
                          <span>Active</span>
                        </label>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                          Monthly Price (KSh — leave blank for Custom)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={draft.monthlyPriceKes ?? ''}
                          onChange={(e) =>
                            setEditingPlans((prev) => ({
                              ...prev,
                              [p.id]: {
                                ...draft,
                                monthlyPriceKes:
                                  e.target.value === '' ? null : Number(e.target.value),
                              },
                            }))
                          }
                          className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-1.5 text-sm font-mono text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                            Msg / Month
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={draft.monthlyMessageLimit}
                            onChange={(e) =>
                              setEditingPlans((prev) => ({
                                ...prev,
                                [p.id]: {
                                  ...draft,
                                  monthlyMessageLimit: Number(e.target.value) || 1,
                                },
                              }))
                            }
                            className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-mono text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                            Tools / Day
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={draft.dailyToolLimit}
                            onChange={(e) =>
                              setEditingPlans((prev) => ({
                                ...prev,
                                [p.id]: {
                                  ...draft,
                                  dailyToolLimit: Number(e.target.value) || 1,
                                },
                              }))
                            }
                            className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-mono text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                          />
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSavePlan(p.id)}
                        className="btn-champagne flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>Save {draft.name} Plan</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {tab === 'payments' && perms.canVerifyPayments && (
              <div className="surface-porcelain rounded-3xl p-6">
                <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                  Kenyan M-Pesa Payment Verification Ledger
                </h2>
                <div className="mt-4 space-y-3">
                  {data.payments.length === 0 ? (
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      No M-Pesa submissions recorded yet.
                    </p>
                  ) : (
                    data.payments.map((pay) => (
                      <div
                        key={pay.id}
                        className="flex flex-col justify-between gap-3 rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 sm:flex-row sm:items-center dark:border-[#42352F] dark:bg-[#211B1B]"
                      >
                        <div className="space-y-1 text-xs tabular-nums">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                              {pay.mpesaCode}
                            </span>
                            <span className="font-semibold text-[#846128] dark:text-[#E8CEA0]">
                              KSh {pay.amountKes.toLocaleString('en-KE')}
                            </span>
                            <span className="text-[#42352F] dark:text-[#D9CCBE]">
                              · {pay.planName}
                            </span>
                            <span
                              className={`font-semibold ${
                                pay.status === 'verified'
                                  ? 'text-[#15803D] dark:text-[#4ADE80]'
                                  : pay.status === 'rejected'
                                    ? 'text-[#805D68] dark:text-[#E5C9D2]'
                                    : 'text-[#846128] dark:text-[#E8CEA0]'
                              }`}
                            >
                              · {pay.status.replace('_', ' ')}
                            </span>
                          </div>
                          <p className="text-[#42352F] dark:text-[#D9CCBE]">
                            {pay.userName} ({pay.userEmail}) · {pay.phoneNumber} ·{' '}
                            {new Date(pay.createdAt).toLocaleString()}
                          </p>
                          {pay.receiptNumber && (
                            <p className="font-mono text-[11px] text-[#15803D] dark:text-[#4ADE80]">
                              Receipt: {pay.receiptNumber}
                            </p>
                          )}
                        </div>

                        {pay.status === 'pending_verification' && (
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              value={paymentNotes[pay.id] || ''}
                              onChange={(e) =>
                                setPaymentNotes((prev) => ({
                                  ...prev,
                                  [pay.id]: e.target.value,
                                }))
                              }
                              placeholder="Optional note..."
                              className="rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-2.5 py-1.5 text-xs text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                            />
                            <button
                              type="button"
                              onClick={() => handleVerifyPayment(pay.id, 'verified')}
                              className="inline-flex items-center gap-1 rounded-xl bg-[#15803D] px-3 py-1.5 text-xs font-semibold text-white"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Verify &amp; Activate</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleVerifyPayment(pay.id, 'rejected')}
                              className="surface-blush inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === 'usage' && (
              <div className="surface-porcelain rounded-3xl p-6">
                <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                  AI Usage Log ({data.usageLogs.length})
                </h2>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#DFD2C1] text-[#705D54] dark:border-[#42352F] dark:text-[#A99B8F]">
                        <th className="py-2 pr-4">Timestamp</th>
                        <th className="py-2 pr-4">User</th>
                        <th className="py-2 pr-4">Feature</th>
                        <th className="py-2 pr-4">Model</th>
                        <th className="py-2">Outcome</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.usageLogs.map((log) => (
                        <tr
                          key={log.id}
                          className="border-b border-[#DFD2C1]/70 last:border-0 dark:border-[#42352F]/70"
                        >
                          <td className="py-2.5 pr-4 text-[#42352F] dark:text-[#D9CCBE]">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-4 text-[#211B1B] dark:text-[#F3E9DC]">
                            {log.userEmail}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-[#42352F] dark:text-[#D9CCBE]">
                            {log.feature}
                          </td>
                          <td className="py-2.5 pr-4 font-mono text-[#705D54] dark:text-[#A99B8F]">
                            {log.model}
                          </td>
                          <td className="py-2.5 font-semibold capitalize text-[#15803D] dark:text-[#4ADE80]">
                            {log.status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === 'support' && perms.canManageSupport && (
              <div className="surface-porcelain space-y-4 rounded-3xl p-6">
                <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                  Customer Support &amp; Enterprise Quotes
                </h2>
                {data.tickets.length === 0 ? (
                  <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">No support tickets yet.</p>
                ) : (
                  data.tickets.map((t) => (
                    <div
                      key={t.id}
                      className="space-y-3 rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 text-xs dark:border-[#42352F] dark:bg-[#211B1B]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                            {t.subject}
                          </span>
                          <span className="ml-2 text-[#705D54] dark:text-[#A99B8F]">
                            by {t.userName} ({t.userEmail}) · {t.category}
                          </span>
                        </div>
                        <span className="capitalize font-semibold text-[#846128] dark:text-[#E8CEA0]">
                          {t.status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-[#42352F] dark:text-[#D9CCBE]">{t.message}</p>
                      <div className="flex flex-wrap gap-2">
                        <input
                          value={ticketReplies[t.id] ?? t.adminReply}
                          onChange={(e) =>
                            setTicketReplies((prev) => ({ ...prev, [t.id]: e.target.value }))
                          }
                          placeholder="Write reply to customer..."
                          className="flex-1 rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-1.5 text-xs text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                        />
                        <button
                          type="button"
                          onClick={() => handleTicketUpdate(t.id, 'in_progress')}
                          className="rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-1.5 text-xs font-semibold text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                        >
                          Mark In Progress
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTicketUpdate(t.id, 'resolved')}
                          className="btn-champagne rounded-xl px-3 py-1.5 text-xs font-semibold"
                        >
                          Resolve &amp; Reply
                        </button>
                      </div>
                    </div>
                  ))
                )}

                {/* Trust & Safety Content Reports */}
                <div className="border-t border-[#DFD2C1] pt-5 dark:border-[#42352F]">
                  <div className="mb-3 flex items-center gap-2">
                    <Flag className="h-4 w-4 text-[#805D68] dark:text-[#E5C9D2]" />
                    <h3 className="text-base font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                      Trust &amp; Safety Content Reports ({data.reports?.length || 0})
                    </h3>
                  </div>
                  {!data.reports || data.reports.length === 0 ? (
                    <p className="text-xs text-[#705D54] dark:text-[#A99B8F]">
                      No safety or accuracy reports submitted.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {data.reports.map((rep) => (
                        <div
                          key={rep.id}
                          className="rounded-2xl border border-[#DFD2C1] bg-[#FFFDF9] p-4 text-xs dark:border-[#42352F] dark:bg-[#211B1B]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#211B1B] dark:text-[#F3E9DC]">
                              [{rep.reason.toUpperCase()}] by {rep.userEmail}
                            </span>
                            <span className="capitalize font-semibold text-[#846128] dark:text-[#E8CEA0]">
                              {rep.status}
                            </span>
                          </div>
                          {rep.details && (
                            <p className="mt-1 text-[#42352F] dark:text-[#D9CCBE]">{rep.details}</p>
                          )}
                          {rep.excerpt && (
                            <p className="mt-1.5 rounded-lg bg-[#F3E9DC]/70 p-2 font-mono text-[11px] text-[#705D54] dark:bg-[#302626] dark:text-[#A99B8F]">
                              &ldquo;{rep.excerpt}&rdquo;
                            </p>
                          )}
                          {rep.status !== 'resolved' && (
                            <div className="mt-2.5 flex gap-2">
                              <button
                                type="button"
                                onClick={() => handleUpdateReport(rep.id, 'reviewed')}
                                className="rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-1 text-xs font-semibold text-[#211B1B] dark:border-[#42352F] dark:bg-[#302626] dark:text-[#F3E9DC]"
                              >
                                Mark Reviewed
                              </button>
                              <button
                                type="button"
                                onClick={() => handleUpdateReport(rep.id, 'resolved')}
                                className="btn-champagne rounded-xl px-3 py-1 text-xs font-semibold"
                              >
                                Resolve Report
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'settings' && perms.canManageSettings && settingsDraft && (
              <div className="grid gap-6 lg:grid-cols-12">
                <form
                  onSubmit={handleSaveSettings}
                  className="surface-porcelain space-y-4 rounded-3xl p-6 lg:col-span-6"
                >
                  <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                    Platform &amp; M-Pesa Configuration
                  </h2>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                        M-Pesa Paybill
                      </label>
                      <input
                        value={settingsDraft.mpesaPaybill}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, mpesaPaybill: e.target.value })
                        }
                        className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm font-mono text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                        Buy Goods Till
                      </label>
                      <input
                        value={settingsDraft.mpesaTillNumber}
                        onChange={(e) =>
                          setSettingsDraft({ ...settingsDraft, mpesaTillNumber: e.target.value })
                        }
                        className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm font-mono text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                      M-Pesa Account Name
                    </label>
                    <input
                      value={settingsDraft.mpesaAccountName}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, mpesaAccountName: e.target.value })
                      }
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                      Support Email
                    </label>
                    <input
                      value={settingsDraft.supportEmail}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, supportEmail: e.target.value })
                      }
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                      Global Announcement Banner (Optional)
                    </label>
                    <input
                      value={settingsDraft.announcement}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, announcement: e.target.value })
                      }
                      placeholder="Leave empty for none"
                      className="w-full rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] px-3 py-2 text-sm text-[#211B1B] dark:border-[#42352F] dark:bg-[#211B1B] dark:text-[#F3E9DC]"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-[#42352F] dark:text-[#D9CCBE]">
                    <input
                      type="checkbox"
                      checked={settingsDraft.maintenanceMode}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          maintenanceMode: e.target.checked,
                        })
                      }
                      className="accent-[#D8B77C]"
                    />
                    <span>Enable Maintenance Mode (admins remain unaffected)</span>
                  </label>

                  <button type="submit" className="btn-champagne rounded-xl px-5 py-2.5 text-xs font-semibold">
                    Save Platform Settings
                  </button>
                </form>

                {/* Security Audit Log */}
                <div className="surface-porcelain rounded-3xl p-6 lg:col-span-6">
                  <h2 className="text-lg font-semibold text-[#211B1B] font-display dark:text-[#F3E9DC]">
                    Security &amp; Access Audit Log
                  </h2>
                  <div className="mt-4 max-h-[380px] space-y-2 overflow-y-auto">
                    {data.securityEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-xl border border-[#DFD2C1] bg-[#FFFDF9] p-3 text-xs dark:border-[#42352F] dark:bg-[#211B1B]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[#846128] dark:text-[#E8CEA0]">
                            {ev.type}
                          </span>
                          <span className="text-[11px] text-[#705D54] tabular-nums dark:text-[#A99B8F]">
                            {new Date(ev.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-1 text-[#211B1B] dark:text-[#F3E9DC]">{ev.detail}</p>
                        <p className="text-[11px] text-[#705D54] dark:text-[#A99B8F]">
                          Actor: {ev.actorEmail}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
      <div className="mt-4">
        <AdminRefunds onNotify={onNotify} />
      </div>
    </div>
  );
}
