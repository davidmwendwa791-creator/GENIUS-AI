import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AiUsageLog,
  AppNotification,
  ContentReport,
  Conversation,
  DeveloperApiKey,
  LearningTopicProgress,
  MpesaPayment,
  PlanId,
  PlatformSettings,
  SecurityAuditEvent,
  SubscriptionPlan,
  SupportTicket,
  TeamWorkspace,
  UploadedFileRecord,
  UserProfile,
  WorkspaceNote,
  WorkspaceProject,
} from '../src/types/genius.ts';

export interface StoredUser extends UserProfile {
  passwordHash: string;
}

export interface StoredApiKey extends DeveloperApiKey {
  keyHash: string;
}

export interface PasswordResetRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  used: boolean;
}

export interface DatabaseSchema {
  users: StoredUser[];
  plans: SubscriptionPlan[];
  conversations: Conversation[];
  files: UploadedFileRecord[];
  notes: WorkspaceNote[];
  projects: WorkspaceProject[];
  learningProgress: LearningTopicProgress[];
  apiKeys: StoredApiKey[];
  workspaces: TeamWorkspace[];
  reports: ContentReport[];
  payments: MpesaPayment[];
  tickets: SupportTicket[];
  usageLogs: AiUsageLog[];
  notifications: AppNotification[];
  securityEvents: SecurityAuditEvent[];
  passwordResets: PasswordResetRecord[];
  settings: PlatformSettings;
  adminCredentialHash: string | null;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');
const IN_MEMORY_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || IN_MEMORY_SESSION_SECRET;
}

function defaultPlans(): SubscriptionPlan[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'free',
      name: 'Free',
      audienceLabel: 'For personal exploration & students',
      monthlyPriceKes: 0,
      monthlyMessageLimit: 60,
      dailyToolLimit: 10,
      maxAttachmentMb: 4,
      features: [
        '60 Gemini AI messages per month',
        '10 daily AI Studio tool runs',
        'Voice transcription & read-aloud TTS',
        'Up to 4 MB file & photo uploads',
      ],
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'starter',
      name: 'Starter',
      audienceLabel: 'For everyday productivity & study',
      monthlyPriceKes: 150,
      monthlyMessageLimit: 300,
      dailyToolLimit: 35,
      maxAttachmentMb: 8,
      features: [
        '300 Gemini AI messages per month',
        '35 daily AI Studio tool runs',
        'Google Search grounded Research mode',
        'Up to 8 MB PDF, image & document uploads',
      ],
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'plus',
      name: 'Plus',
      audienceLabel: 'For creators & growing professionals',
      monthlyPriceKes: 350,
      monthlyMessageLimit: 1000,
      dailyToolLimit: 100,
      maxAttachmentMb: 12,
      features: [
        '1,000 Gemini AI messages per month',
        '100 daily AI Studio tool runs',
        'Priority access to Writing, CV & Social Studios',
        'Saved library, exportable decks & receipts',
      ],
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'pro',
      name: 'Pro',
      audienceLabel: 'For engineers, analysts & power users',
      monthlyPriceKes: 750,
      monthlyMessageLimit: 3500,
      dailyToolLimit: 300,
      maxAttachmentMb: 15,
      features: [
        '3,500 Gemini AI messages per month',
        '300 daily AI Studio tool runs',
        'Deep coding, data analysis & PDF intelligence',
        'Priority support ticket SLA',
      ],
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'business',
      name: 'Business',
      audienceLabel: 'For teams, agencies & SMEs',
      monthlyPriceKes: 1500,
      monthlyMessageLimit: 10000,
      dailyToolLimit: 1000,
      maxAttachmentMb: 15,
      features: [
        '10,000 Gemini AI messages per month',
        '1,000 daily AI Studio tool runs',
        'Business planning, website & deck studios',
        'Dedicated Kenyan & global billing support',
      ],
      isActive: true,
      updatedAt: now,
    },
    {
      id: 'enterprise',
      name: 'Enterprise',
      audienceLabel: 'For institutions & large organizations',
      monthlyPriceKes: null,
      monthlyMessageLimit: 100000,
      dailyToolLimit: 10000,
      maxAttachmentMb: 25,
      features: [
        'Custom monthly message & tool allocation',
        'Custom M-Pesa Paybill & invoice settlement',
        'Dedicated account manager & onboarding',
        'Custom retention & security governance',
      ],
      isActive: true,
      updatedAt: now,
    },
  ];
}

function defaultDatabase(): DatabaseSchema {
  return {
    users: [],
    plans: defaultPlans(),
    conversations: [],
    files: [],
    notes: [],
    projects: [],
    learningProgress: [],
    apiKeys: [],
    workspaces: [],
    reports: [],
    payments: [],
    tickets: [],
    usageLogs: [],
    notifications: [],
    securityEvents: [],
    passwordResets: [],
    settings: {
      mpesaPaybill: '522533',
      mpesaAccountName: 'GENIUS AI LTD',
      mpesaTillNumber: '8492014',
      supportEmail: 'support@geniusai.platform',
      announcement: '',
      maintenanceMode: false,
      adminClaimed: false,
    },
    adminCredentialHash: null,
  };
}

let cachedDb: DatabaseSchema | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export function loadDb(): DatabaseSchema {
  if (cachedDb) return cachedDb;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    cachedDb = defaultDatabase();
    fs.writeFileSync(DATA_FILE, JSON.stringify(cachedDb, null, 2), 'utf8');
    return cachedDb;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    const base = defaultDatabase();
    cachedDb = {
      ...base,
      ...parsed,
      plans: parsed.plans && parsed.plans.length > 0 ? parsed.plans : base.plans,
      settings: { ...base.settings, ...(parsed.settings || {}) },
    };
    return cachedDb;
  } catch {
    cachedDb = defaultDatabase();
    return cachedDb;
  }
}

export async function saveDb(mutator: (db: DatabaseSchema) => void): Promise<DatabaseSchema> {
  const run = async () => {
    const db = loadDb();
    mutator(db);
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
    fs.renameSync(tmpFile, DATA_FILE);
    return db;
  };
  const next = writeQueue.then(run, run);
  writeQueue = next.then(() => undefined, () => undefined);
  return next;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function timingSafeStringMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signSessionToken(userId: string): string {
  const payload = {
    sub: userId,
    iat: Date.now(),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): { sub: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  if (!timingSafeStringMatch(sig, expectedSig)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!decoded.sub || !decoded.exp || Date.now() > decoded.exp) {
      return null;
    }
    return { sub: decoded.sub };
  } catch {
    return null;
  }
}

export function sanitizeUser(user: StoredUser): UserProfile {
  const { passwordHash: _omit, ...profile } = user;
  return profile;
}

export function getPlanById(db: DatabaseSchema, planId: PlanId): SubscriptionPlan {
  return db.plans.find((p) => p.id === planId) ?? db.plans[0];
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

export function sanitizeApiKey(record: StoredApiKey): DeveloperApiKey {
  const { keyHash: _omit, ...rest } = record;
  return rest;
}

export function createRedactedBackupPayload() {
  const db = loadDb();
  return {
    exportedAt: new Date().toISOString(),
    schemaVersion: 2,
    users: db.users.map(sanitizeUser),
    plans: db.plans,
    conversationsCount: db.conversations.length,
    conversations: db.conversations,
    files: db.files,
    notes: db.notes,
    projects: db.projects,
    learningProgress: db.learningProgress,
    apiKeys: db.apiKeys.map(sanitizeApiKey),
    workspaces: db.workspaces,
    reports: db.reports,
    payments: db.payments,
    tickets: db.tickets,
    usageLogs: db.usageLogs,
    securityEvents: db.securityEvents,
    settings: db.settings,
  };
}

export function writeBackupSnapshot(): { fileName: string; sizeBytes: number; createdAt: string } {
  const backupsDir = path.join(DATA_DIR, 'backups');
  if (!fs.existsSync(backupsDir)) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `genius-backup-${stamp}.json`;
  const payload = JSON.stringify(createRedactedBackupPayload(), null, 2);
  fs.writeFileSync(path.join(backupsDir, fileName), payload, 'utf8');
  return {
    fileName,
    sizeBytes: Buffer.byteLength(payload, 'utf8'),
    createdAt: new Date().toISOString(),
  };
}

export function getEffectivePermissions(user: Pick<UserProfile, 'role' | 'staffPermissions'>) {
  if (user.role === 'admin') {
    return {
      canManageUsers: true,
      canManagePlans: true,
      canVerifyPayments: true,
      canManageSupport: true,
      canManageSettings: true,
    };
  }
  if (user.role === 'staff') {
    return {
      canManageUsers: Boolean(user.staffPermissions?.canManageUsers),
      canManagePlans: Boolean(user.staffPermissions?.canManagePlans),
      canVerifyPayments: Boolean(user.staffPermissions?.canVerifyPayments),
      canManageSupport: Boolean(user.staffPermissions?.canManageSupport),
      canManageSettings: Boolean(user.staffPermissions?.canManageSettings),
    };
  }
  return {
    canManageUsers: false,
    canManagePlans: false,
    canVerifyPayments: false,
    canManageSupport: false,
    canManageSettings: false,
  };
}


