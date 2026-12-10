import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  createRedactedBackupPayload,
  getEffectivePermissions,
  getPlanById,
  hashApiKey,
  hashPassword,
  loadDb,
  sanitizeApiKey,
  sanitizeUser,
  saveDb,
  signSessionToken,
  timingSafeStringMatch,
  verifyPassword,
  verifySessionToken,
  writeBackupSnapshot,
  type StoredUser,
} from './server/db.ts';
import {
  maskPhone,
  normalizeKenyanPhone,
  samePhoneNumber,
  validateKenyanPhone,
} from './server/phone.ts';
import {
  darajaPassword,
  darajaTimestamp,
  decideStkCallback,
  describePaymentStatus,
  findPaymentByCode,
  findPendingPaymentForPlan,
  isPlanPayable,
  nextReceiptNumber,
} from './server/payments.ts';
import {
  applyReadState,
  buildNotificationFeed,
  countUnread,
  resolveNotificationPreferences,
} from './server/notifications.ts';
import type { MpesaPayment, NotificationPreferences } from './src/types/genius.ts';
import {
  FALLBACK_TEXT_MODEL,
  GeminiServiceError,
  PRIMARY_TEXT_MODEL,
  PRIMARY_TRANSCRIBE_MODEL,
  TTS_MODEL,
  generateInteractiveQuiz,
  getAvailableModels,
  getAvailableVoices,
  isGeminiConfigured,
  runGeniusTool,
  runSinglePrompt,
  streamGeniusChat,
  synthesizeSpeechBase64,
  transcribeAudioBase64,
  type InputAttachmentPart,
} from './server/gemini.ts';
import {
  OAUTH_EXCHANGE_COOKIE,
  OAUTH_STATE_COOKIE,
  consumeOAuthState,
  consumeOneTimeExchange,
  createOAuthState,
  createOneTimeExchange,
  getGoogleRedirectUri,
  isAllowedOrigin,
  parseCookies,
  renderOAuthCallbackHtml,
} from './server/oauthHelpers.ts';
import type {
  AccountType,
  ChatMessage,
  ChatMode,
  FontScale,
  IntegrationStatus,
  ModelChoice,
  PersonalizationConfig,
  PlanId,
  PreferredCurrency,
  StaffPermissions,
  ToolId,
} from './src/types/genius.ts';

interface AuthedRequest extends Request {
  user?: StoredUser;
}

const serverStartedAt = Date.now();
const runtimeMetrics = {
  totalHttpRequests: 0,
  apiErrorCount: 0,
  rateLimitedCount: 0,
  geminiSuccessCount: 0,
  geminiErrorCount: 0,
};

function createRateLimiter(windowMs: number, maxRequests: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const key = `${req.user?.id || req.ip || 'anon'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const existing = buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      if (buckets.size > 5000) {
        for (const [k, v] of buckets) {
          if (now >= v.resetAt) buckets.delete(k);
        }
      }
      next();
      return;
    }
    existing.count += 1;
    if (existing.count > maxRequests) {
      runtimeMetrics.rateLimitedCount += 1;
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec} seconds and try again.`,
      });
      return;
    }
    next();
  };
}

const authRateLimiter = createRateLimiter(5 * 60 * 1000, 40);
const aiRateLimiter = createRateLimiter(60 * 1000, 45);

const PORT = 3000;

function getIntegrationStatus(): IntegrationStatus {
  const db = loadDb();
  const adminEnv = process.env.ADMIN_PASSCODE?.trim();
  const googleId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const mpesaKey = process.env.MPESA_CONSUMER_KEY?.trim();
  const mpesaSecret = process.env.MPESA_CONSUMER_SECRET?.trim();
  const mpesaShortcode = process.env.MPESA_SHORTCODE?.trim();
  const mpesaPasskey = process.env.MPESA_PASSKEY?.trim();
  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();

  return {
    geminiConfigured: isGeminiConfigured(),
    googleOAuthConfigured: Boolean(googleId && googleSecret),
    mpesaDarajaConfigured: Boolean(mpesaKey && mpesaSecret && mpesaShortcode && mpesaPasskey),
    stripeConfigured: Boolean(stripeKey),
    smtpConfigured: Boolean(smtpHost),
    adminPasscodeEnvConfigured: Boolean(adminEnv),
    adminClaimed: Boolean(db.adminCredentialHash || db.settings.adminClaimed),
  };
}

function attachUserIfPresent(req: AuthedRequest, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const verified = verifySessionToken(token);
    if (verified) {
      const db = loadDb();
      const user = db.users.find((u) => u.id === verified.sub);
      if (user) {
        req.user = user;
      }
    }
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  if (req.user.planStatus === 'suspended') {
    res.status(403).json({ error: 'Your account is currently suspended. Contact support.' });
    return;
  }
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

function requireConsoleAccess(perm?: keyof StaffPermissions) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user || (req.user.role !== 'admin' && req.user.role !== 'staff')) {
      res.status(403).json({ error: 'Administrator or staff privileges required.' });
      return;
    }
    if (perm && req.user.role !== 'admin') {
      const perms = getEffectivePermissions(req.user);
      if (!perms[perm]) {
        res.status(403).json({ error: 'Your staff account lacks permission for this action.' });
        return;
      }
    }
    next();
  };
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Phone helpers live in server/phone.ts so they can be unit tested.

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
      runtimeMetrics.totalHttpRequests += 1;
      res.on('finish', () => {
        if (res.statusCode >= 500) {
          runtimeMetrics.apiErrorCount += 1;
        }
      });
    }
    next();
  });
  app.use(attachUserIfPresent);
  app.use('/api/auth/login', authRateLimiter);
  app.use('/api/auth/register', authRateLimiter);
  app.use('/api/auth/forgot-password', authRateLimiter);
  app.use('/api/chat/stream', aiRateLimiter);
  app.use('/api/tools/run', aiRateLimiter);
  app.use('/api/learning/quiz', aiRateLimiter);
  app.use('/api/v1/', aiRateLimiter);

  // Health & integration status
  app.get('/api/health', (_req, res) => {
    const db = loadDb();
    const totalGemini = runtimeMetrics.geminiSuccessCount + runtimeMetrics.geminiErrorCount;
    const availabilityPct =
      totalGemini > 0
        ? Math.round((runtimeMetrics.geminiSuccessCount / totalGemini) * 1000) / 10
        : 100;
    res.json({
      ok: true,
      integrations: getIntegrationStatus(),
      metrics: {
        uptimeSeconds: Math.floor((Date.now() - serverStartedAt) / 1000),
        totalHttpRequests: runtimeMetrics.totalHttpRequests,
        apiErrorCount: runtimeMetrics.apiErrorCount,
        rateLimitedCount: runtimeMetrics.rateLimitedCount,
        geminiSuccessCount: runtimeMetrics.geminiSuccessCount,
        geminiErrorCount: runtimeMetrics.geminiErrorCount,
        availabilityPct,
      },
      settings: {
        mpesaPaybill: db.settings.mpesaPaybill,
        mpesaAccountName: db.settings.mpesaAccountName,
        mpesaTillNumber: db.settings.mpesaTillNumber,
        supportEmail: db.settings.supportEmail,
        announcement: db.settings.announcement,
        maintenanceMode: db.settings.maintenanceMode,
      },
    });
  });

  app.get('/api/gemini/models', (_req, res) => {
    res.json({
      geminiConfigured: isGeminiConfigured(),
      models: getAvailableModels(),
      voices: getAvailableVoices(),
    });
  });

  // Genius Brain — transparent routing, availability and reliability surface
  app.get('/api/brain/status', (_req, res) => {
    const configured = isGeminiConfigured();
    const totalGemini = runtimeMetrics.geminiSuccessCount + runtimeMetrics.geminiErrorCount;
    res.json({
      configured,
      routing: {
        reasoning: PRIMARY_TEXT_MODEL,
        fallback: FALLBACK_TEXT_MODEL,
        transcription: PRIMARY_TRANSCRIBE_MODEL,
        speech: TTS_MODEL,
      },
      models: getAvailableModels(),
      voices: getAvailableVoices(),
      availabilityPct:
        totalGemini > 0
          ? Math.round((runtimeMetrics.geminiSuccessCount / totalGemini) * 1000) / 10
          : null,
      guidance: configured
        ? 'GENIUS Brain is connected to the configured model provider.'
        : 'GENIUS Brain has no model provider configured. Add GEMINI_API_KEY in Settings to enable live answers.',
    });
  });

  // Public subscription plans + M-Pesa instructions
  app.get('/api/plans', (_req, res) => {
    const db = loadDb();
    const status = getIntegrationStatus();
    res.json({
      plans: db.plans.filter((p) => p.isActive),
      mpesa: {
        paybill: db.settings.mpesaPaybill,
        accountName: db.settings.mpesaAccountName,
        tillNumber: db.settings.mpesaTillNumber,
      },
      darajaConfigured: status.mpesaDarajaConfigured,
      stripeConfigured: status.stripeConfigured,
    });
  });

  // --- AUTHENTICATION ROUTES ---
  app.post('/api/auth/register', async (req, res) => {
    const {
      fullName,
      email,
      password,
      countryCode,
      phoneNumber,
      accountType,
      companyName,
    } = req.body as Record<string, string>;

    const cleanName = (fullName || '').trim();
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanPhone = (phoneNumber || '').trim();
    const cleanCode = (countryCode || '+254').trim();

    if (cleanName.length < 2 || cleanName.length > 100) {
      res.status(400).json({ error: 'Please provide your full name (2-100 characters).' });
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    if (!/^\+\d{1,4}$/.test(cleanCode)) {
      res.status(400).json({ error: 'Please select a valid international country code.' });
      return;
    }
    if (cleanPhone.replace(/\D/g, '').length < 6) {
      res.status(400).json({ error: 'Please provide a valid phone number.' });
      return;
    }

    const db = loadDb();
    if (db.users.some((u) => u.email === cleanEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const validAccountTypes: AccountType[] = [
      'individual',
      'student',
      'professional',
      'creator',
      'business',
    ];
    const resolvedType: AccountType = validAccountTypes.includes(accountType as AccountType)
      ? (accountType as AccountType)
      : 'individual';

    const now = new Date().toISOString();
    const newUser: StoredUser = {
      id: `usr_${crypto.randomUUID()}`,
      fullName: cleanName,
      email: cleanEmail,
      countryCode: cleanCode,
      phoneNumber: cleanPhone,
      accountType: resolvedType,
      companyName: (companyName || '').trim().slice(0, 120),
      bio: '',
      preferredLanguage: 'English',
      role: 'user',
      planId: 'free',
      planStatus: 'active',
      planExpiresAt: null,
      passwordHash: hashPassword(password),
      createdAt: now,
      updatedAt: now,
    };

    await saveDb((store) => {
      store.users.push(newUser);
      store.securityEvents.unshift({
        id: `sec_${crypto.randomUUID()}`,
        type: 'USER_REGISTERED',
        actorEmail: cleanEmail,
        detail: `New ${resolvedType} account registered (${cleanCode})`,
        createdAt: now,
      });
      store.securityEvents = store.securityEvents.slice(0, 200);
    });

    const token = signSessionToken(newUser.id);
    res.status(201).json({
      token,
      user: sanitizeUser(newUser),
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body as Record<string, string>;
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const db = loadDb();
    const user = db.users.find((u) => u.email === cleanEmail);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      await saveDb((store) => {
        store.securityEvents.unshift({
          id: `sec_${crypto.randomUUID()}`,
          type: 'LOGIN_FAILED',
          actorEmail: cleanEmail || 'unknown',
          detail: 'Invalid email or password login attempt.',
          createdAt: new Date().toISOString(),
        });
        store.securityEvents = store.securityEvents.slice(0, 200);
      });
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.planStatus === 'suspended') {
      res.status(403).json({ error: 'This account has been suspended by an administrator.' });
      return;
    }

    const token = signSessionToken(user.id);
    res.json({
      token,
      user: sanitizeUser(user),
    });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const user = req.user!;
    const plan = getPlanById(db, user.planId);
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const monthlyUsage = db.usageLogs.filter(
      (log) => log.userId === user.id && log.createdAt >= monthStart
    ).length;

    res.json({
      user: sanitizeUser(user),
      plan,
      monthlyUsage,
      integrations: getIntegrationStatus(),
    });
  });

  app.patch('/api/auth/profile', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const {
      fullName,
      countryCode,
      phoneNumber,
      accountType,
      companyName,
      bio,
      avatarUrl,
      preferredLanguage,
      personalization,
    } = req.body as {
      fullName?: string;
      countryCode?: string;
      phoneNumber?: string;
      accountType?: string;
      companyName?: string;
      bio?: string;
      avatarUrl?: string;
      preferredLanguage?: string;
      personalization?: Partial<PersonalizationConfig>;
    };

    let updatedUser: StoredUser | null = null;
    await saveDb((store) => {
      const target = store.users.find((u) => u.id === user.id);
      if (!target) return;
      if (typeof fullName === 'string' && fullName.trim().length >= 2) {
        target.fullName = fullName.trim().slice(0, 100);
      }
      if (typeof countryCode === 'string' && /^\+\d{1,4}$/.test(countryCode.trim())) {
        target.countryCode = countryCode.trim();
      }
      if (typeof phoneNumber === 'string' && phoneNumber.trim().length >= 6) {
        target.phoneNumber = phoneNumber.trim().slice(0, 24);
      }
      if (
        typeof accountType === 'string' &&
        ['individual', 'student', 'professional', 'creator', 'business'].includes(accountType)
      ) {
        target.accountType = accountType as AccountType;
      }
      if (typeof companyName === 'string') {
        target.companyName = companyName.trim().slice(0, 120);
      }
      if (typeof bio === 'string') {
        target.bio = bio.trim().slice(0, 400);
      }
      if (typeof avatarUrl === 'string') {
        const trimmedAvatar = avatarUrl.trim();
        if (trimmedAvatar === '') {
          target.avatarUrl = undefined;
        } else if (
          /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmedAvatar) &&
          trimmedAvatar.length <= 450000
        ) {
          target.avatarUrl = trimmedAvatar;
        }
      }
      if (typeof preferredLanguage === 'string' && preferredLanguage.trim()) {
        target.preferredLanguage = preferredLanguage.trim().slice(0, 40);
      }
      if (personalization && typeof personalization === 'object') {
        const current: PersonalizationConfig = target.personalization || {
          preferredModel: 'auto',
          responseStyle: 'balanced',
          expertiseLevel: 'adaptive',
          customInstructions: '',
          memoryEnabled: true,
        };
        const nextModel: ModelChoice =
          personalization.preferredModel &&
          ['auto', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'].includes(
            personalization.preferredModel
          )
            ? personalization.preferredModel
            : current.preferredModel;
        const nextStyle =
          personalization.responseStyle &&
          ['balanced', 'concise', 'detailed'].includes(personalization.responseStyle)
            ? personalization.responseStyle
            : current.responseStyle;
        const nextLevel =
          personalization.expertiseLevel &&
          ['adaptive', 'beginner', 'expert'].includes(personalization.expertiseLevel)
            ? personalization.expertiseLevel
            : current.expertiseLevel;
        const nextCustom =
          typeof personalization.customInstructions === 'string'
            ? personalization.customInstructions.trim().slice(0, 600)
            : current.customInstructions;
        const nextMemory =
          typeof personalization.memoryEnabled === 'boolean'
            ? personalization.memoryEnabled
            : current.memoryEnabled !== false;
        const nextFontSize: FontScale =
          personalization.fontSize && ['small', 'medium', 'large'].includes(personalization.fontSize)
            ? personalization.fontSize
            : current.fontSize || 'medium';
        const nextReducedMotion =
          typeof personalization.reducedMotion === 'boolean'
            ? personalization.reducedMotion
            : Boolean(current.reducedMotion);
        const nextHighContrast =
          typeof personalization.highContrast === 'boolean'
            ? personalization.highContrast
            : Boolean(current.highContrast);
        const nextCurrency: PreferredCurrency =
          personalization.preferredCurrency &&
          ['KES', 'USD', 'EUR', 'GBP'].includes(personalization.preferredCurrency)
            ? personalization.preferredCurrency
            : current.preferredCurrency || 'KES';
        const nextTimeZone =
          typeof personalization.timeZone === 'string' && personalization.timeZone.trim()
            ? personalization.timeZone.trim().slice(0, 64)
            : current.timeZone || 'Africa/Nairobi';
        const nextAiTrainingOptOut =
          typeof personalization.aiTrainingOptOut === 'boolean'
            ? personalization.aiTrainingOptOut
            : Boolean(current.aiTrainingOptOut);
        const nextAnalyticsConsent =
          typeof personalization.analyticsConsent === 'boolean'
            ? personalization.analyticsConsent
            : current.analyticsConsent !== false;

        target.personalization = {
          preferredModel: nextModel,
          responseStyle: nextStyle,
          expertiseLevel: nextLevel,
          customInstructions: nextCustom,
          memoryEnabled: nextMemory,
          fontSize: nextFontSize,
          reducedMotion: nextReducedMotion,
          highContrast: nextHighContrast,
          preferredCurrency: nextCurrency,
          timeZone: nextTimeZone,
          aiTrainingOptOut: nextAiTrainingOptOut,
          analyticsConsent: nextAnalyticsConsent,
        };
      }
      target.updatedAt = new Date().toISOString();
      updatedUser = target;
    });

    if (!updatedUser) {
      res.status(404).json({ error: 'User profile not found.' });
      return;
    }
    res.json({ user: sanitizeUser(updatedUser) });
  });

  // Privacy & Data Rights: Full Personal Archive Export + Account Deletion
  app.get('/api/auth/export', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const db = loadDb();
    const archive = {
      exportedAt: new Date().toISOString(),
      platform: 'GENIUS AI',
      account: sanitizeUser(user),
      conversations: db.conversations.filter((c) => c.userId === user.id),
      files: db.files.filter((f) => f.userId === user.id),
      notes: db.notes.filter((n) => n.userId === user.id),
      projects: db.projects.filter((p) => p.userId === user.id),
      learningProgress: db.learningProgress.filter((l) => l.userId === user.id),
      workspaces: db.workspaces.filter(
        (w) => w.ownerId === user.id || w.members.some((m) => m.email === user.email)
      ),
      apiKeys: db.apiKeys.filter((k) => k.userId === user.id).map(sanitizeApiKey),
      payments: db.payments.filter((p) => p.userId === user.id),
      tickets: db.tickets.filter((t) => t.userId === user.id),
      reports: db.reports.filter((r) => r.userId === user.id),
    };

    await saveDb((store) => {
      store.securityEvents.unshift({
        id: `sec_${crypto.randomUUID()}`,
        type: 'USER_DATA_EXPORTED',
        actorEmail: user.email,
        detail: 'User downloaded personal data archive.',
        createdAt: new Date().toISOString(),
      });
      store.securityEvents = store.securityEvents.slice(0, 200);
    });

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="genius-ai-export-${user.id.slice(0, 12)}.json"`
    );
    res.send(JSON.stringify(archive, null, 2));
  });

  app.delete('/api/auth/account', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { confirmText, password } = (req.body || {}) as {
      confirmText?: string;
      password?: string;
    };

    if ((confirmText || '').trim().toUpperCase() !== 'DELETE') {
      res.status(400).json({ error: 'Type DELETE to confirm permanent account deletion.' });
      return;
    }

    if (password && !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Incorrect password confirmation.' });
      return;
    }

    await saveDb((store) => {
      store.users = store.users.filter((u) => u.id !== user.id);
      store.conversations = store.conversations.filter((c) => c.userId !== user.id);
      store.files = store.files.filter((f) => f.userId !== user.id);
      store.notes = store.notes.filter((n) => n.userId !== user.id);
      store.projects = store.projects.filter((p) => p.userId !== user.id);
      store.learningProgress = store.learningProgress.filter((l) => l.userId !== user.id);
      store.apiKeys = store.apiKeys.filter((k) => k.userId !== user.id);
      store.workspaces = store.workspaces.filter((w) => w.ownerId !== user.id);
      store.securityEvents.unshift({
        id: `sec_${crypto.randomUUID()}`,
        type: 'USER_ACCOUNT_DELETED',
        actorEmail: user.email,
        detail: 'Account and owned workspace records permanently deleted by user.',
        createdAt: new Date().toISOString(),
      });
      store.securityEvents = store.securityEvents.slice(0, 200);
    });

    res.json({ ok: true, message: 'Account and personal data deleted permanently.' });
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { currentPassword, newPassword } = req.body as Record<string, string>;
    if (!currentPassword || !newPassword || newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    if (!verifyPassword(currentPassword, user.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    await saveDb((store) => {
      const target = store.users.find((u) => u.id === user.id);
      if (target) {
        target.passwordHash = hashPassword(newPassword);
        target.updatedAt = new Date().toISOString();
      }
    });
    res.json({ ok: true, message: 'Password updated successfully.' });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const { email } = req.body as Record<string, string>;
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    const status = getIntegrationStatus();
    if (!status.smtpConfigured) {
      res.status(503).json({
        error:
          'Automated password recovery emails require SMTP credentials (SMTP_HOST, SMTP_USER, SMTP_PASS) in Settings > Secrets. You may also contact your platform administrator via support.',
        requiresConfiguration: ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'],
      });
      return;
    }

    const db = loadDb();
    const target = db.users.find((u) => u.email === cleanEmail);
    if (target) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      await saveDb((store) => {
        store.passwordResets.push({
          id: `rst_${crypto.randomUUID()}`,
          userId: target.id,
          tokenHash,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
          used: false,
        });
      });
    }
    res.json({
      ok: true,
      message: 'If an account matches that email, recovery instructions have been dispatched.',
    });
  });

  app.get('/api/auth/google/status', (_req, res) => {
    const status = getIntegrationStatus();
    res.json({
      configured: status.googleOAuthConfigured,
      requiredEnv: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
      redirectUri: getGoogleRedirectUri(),
    });
  });

  app.get('/api/auth/google/url', (_req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      res.status(503).json({
        error: 'Google Sign-In requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Settings > Secrets.',
        requiresConfiguration: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
      });
      return;
    }
    const { state, nonce } = createOAuthState();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getGoogleRedirectUri(),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    res.cookie(OAUTH_STATE_COOKIE, nonce, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/auth/callback',
      maxAge: 600 * 1000,
    });
    res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
  });

  const handleGoogleCallback = async (req: Request, res: Response) => {
    const code = typeof req.query.code === 'string' ? req.query.code : undefined;
    const state = typeof req.query.state === 'string' ? req.query.state : undefined;
    const oauthErr = typeof req.query.error === 'string' ? req.query.error : undefined;

    const cookies = parseCookies(req.headers.cookie);
    const cookieNonce = cookies[OAUTH_STATE_COOKIE];
    res.clearCookie(OAUTH_STATE_COOKIE, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/auth/callback',
    });

    if (oauthErr) {
      res.status(400).send(renderOAuthCallbackHtml(false, `Google Sign-In declined: ${oauthErr}`));
      return;
    }
    if (!code || !consumeOAuthState(state, cookieNonce)) {
      res.status(400).send(renderOAuthCallbackHtml(false, 'Security state validation failed. Please retry.'));
      return;
    }

    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    if (!clientId || !clientSecret) {
      res.status(500).send(renderOAuthCallbackHtml(false, 'Google OAuth credentials are not configured.'));
      return;
    }

    try {
      const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: getGoogleRedirectUri(),
          grant_type: 'authorization_code',
        }),
      });
      const tokenJson = (await tokenResp.json().catch(() => ({}))) as { access_token?: string; error?: string };
      if (!tokenResp.ok || !tokenJson.access_token) {
        res.status(400).send(renderOAuthCallbackHtml(false, tokenJson.error || 'Could not complete Google token exchange.'));
        return;
      }

      const profileResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const profile = (await profileResp.json().catch(() => ({}))) as {
        email?: string;
        name?: string;
        picture?: string;
      };
      if (!profileResp.ok || !profile.email) {
        res.status(400).send(renderOAuthCallbackHtml(false, 'Google account email was not returned.'));
        return;
      }

      const cleanEmail = profile.email.trim().toLowerCase();
      const now = new Date().toISOString();
      let userId = '';

      await saveDb((store) => {
        let user = store.users.find((u) => u.email === cleanEmail);
        if (!user) {
          user = {
            id: `usr_${crypto.randomUUID()}`,
            fullName: (profile.name || cleanEmail.split('@')[0]).trim().slice(0, 100),
            email: cleanEmail,
            countryCode: '+254',
            phoneNumber: '0700000000',
            accountType: 'individual',
            companyName: '',
            bio: '',
            avatarUrl: profile.picture && profile.picture.startsWith('https://') ? profile.picture : undefined,
            preferredLanguage: 'English',
            role: 'user',
            planId: 'free',
            planStatus: 'active',
            planExpiresAt: null,
            passwordHash: hashPassword(crypto.randomBytes(24).toString('hex')),
            createdAt: now,
            updatedAt: now,
          };
          store.users.push(user);
          store.securityEvents.unshift({
            id: `sec_${crypto.randomUUID()}`,
            type: 'GOOGLE_OAUTH_REGISTERED',
            actorEmail: cleanEmail,
            detail: 'Account created via Google Sign-In.',
            createdAt: now,
          });
        } else if (profile.picture && profile.picture.startsWith('https://') && !user.avatarUrl) {
          user.avatarUrl = profile.picture;
          user.updatedAt = now;
        }
        userId = user.id;
      });

      const exchangeToken = createOneTimeExchange(userId);
      res.cookie(OAUTH_EXCHANGE_COOKIE, exchangeToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/api/auth/google/exchange',
        maxAge: 180 * 1000,
      });
      res.send(renderOAuthCallbackHtml(true));
    } catch {
      res.status(500).send(renderOAuthCallbackHtml(false, 'Google authentication encountered an error.'));
    }
  };

  app.get('/auth/callback', handleGoogleCallback);
  app.get('/auth/callback/', handleGoogleCallback);

  app.post('/api/auth/google/exchange', (req, res) => {
    if (!isAllowedOrigin(req.headers.origin) && process.env.APP_URL) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }
    const cookies = parseCookies(req.headers.cookie);
    const exchangeCode = cookies[OAUTH_EXCHANGE_COOKIE];
    res.clearCookie(OAUTH_EXCHANGE_COOKIE, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/api/auth/google/exchange',
    });

    const userId = consumeOneTimeExchange(exchangeCode);
    if (!userId) {
      res.status(401).json({ error: 'OAuth session expired or invalid.' });
      return;
    }
    const db = loadDb();
    const user = db.users.find((u) => u.id === userId);
    if (!user) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    const token = signSessionToken(user.id);
    res.json({ token, user: sanitizeUser(user) });
  });

  // --- ADMIN FIRST-RUN CLAIM / PASSCODE VERIFICATION ---
  app.get('/api/admin/claim-status', (_req, res) => {
    const status = getIntegrationStatus();
    res.json({
      adminPasscodeEnvConfigured: status.adminPasscodeEnvConfigured,
      adminClaimed: status.adminClaimed,
    });
  });

  app.post('/api/admin/claim', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { passcode } = req.body as Record<string, string>;
    const envPasscode = process.env.ADMIN_PASSCODE?.trim();
    const db = loadDb();

    if (envPasscode) {
      if (!passcode || !timingSafeStringMatch(passcode, envPasscode)) {
        await saveDb((store) => {
          store.securityEvents.unshift({
            id: `sec_${crypto.randomUUID()}`,
            type: 'ADMIN_CLAIM_DENIED',
            actorEmail: user.email,
            detail: 'Incorrect ADMIN_PASSCODE submitted.',
            createdAt: new Date().toISOString(),
          });
        });
        res.status(403).json({ error: 'Invalid administrator passcode.' });
        return;
      }
      let promoted: StoredUser | null = null;
      await saveDb((store) => {
        const target = store.users.find((u) => u.id === user.id);
        if (target) {
          target.role = 'admin';
          target.updatedAt = new Date().toISOString();
          promoted = target;
        }
        store.settings.adminClaimed = true;
        store.securityEvents.unshift({
          id: `sec_${crypto.randomUUID()}`,
          type: 'ADMIN_ELEVATED',
          actorEmail: user.email,
          detail: 'Administrator access verified via server ADMIN_PASSCODE.',
          createdAt: new Date().toISOString(),
        });
      });
      res.json({ user: promoted ? sanitizeUser(promoted) : sanitizeUser(user) });
      return;
    }

    // No ADMIN_PASSCODE env configured: allow one-time first-run admin claim, or verify against claimed hash
    if (db.adminCredentialHash) {
      if (!passcode || !verifyPassword(passcode, db.adminCredentialHash)) {
        res.status(403).json({
          error:
            'Administrator access has already been claimed. Enter the claimed admin passcode or configure ADMIN_PASSCODE in Secrets.',
        });
        return;
      }
      let promoted: StoredUser | null = null;
      await saveDb((store) => {
        const target = store.users.find((u) => u.id === user.id);
        if (target) {
          target.role = 'admin';
          target.updatedAt = new Date().toISOString();
          promoted = target;
        }
      });
      res.json({ user: promoted ? sanitizeUser(promoted) : sanitizeUser(user) });
      return;
    }

    if (!passcode || passcode.length < 8) {
      res.status(400).json({
        error: 'Choose an administrator passcode of at least 8 characters to claim admin access.',
      });
      return;
    }

    let promoted: StoredUser | null = null;
    await saveDb((store) => {
      store.adminCredentialHash = hashPassword(passcode);
      store.settings.adminClaimed = true;
      const target = store.users.find((u) => u.id === user.id);
      if (target) {
        target.role = 'admin';
        target.updatedAt = new Date().toISOString();
        promoted = target;
      }
      store.securityEvents.unshift({
        id: `sec_${crypto.randomUUID()}`,
        type: 'ADMIN_CLAIMED',
        actorEmail: user.email,
        detail: 'First-run administrator credential claimed and locked.',
        createdAt: new Date().toISOString(),
      });
    });

    res.json({ user: promoted ? sanitizeUser(promoted) : sanitizeUser(user) });
  });

  // --- MAIN AI CHAT (STREAMING SSE) ---
  app.post('/api/chat/stream', async (req: AuthedRequest, res) => {
    const db = loadDb();
    if (db.settings.maintenanceMode && req.user?.role !== 'admin') {
      res.status(503).json({ error: 'GENIUS AI is temporarily in maintenance mode.' });
      return;
    }

    if (!isGeminiConfigured()) {
      res.status(503).json({
        error: 'Gemini AI key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const {
      prompt,
      history,
      mode,
      attachments,
      conversationId,
      personalization,
      voiceConversation,
      continueFrom,
    } = req.body as {
      prompt?: string;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      mode?: ChatMode;
      attachments?: InputAttachmentPart[];
      conversationId?: string;
      personalization?: Partial<PersonalizationConfig>;
      voiceConversation?: boolean;
      continueFrom?: string;
    };

    const cleanPrompt = (prompt || '').trim();
    const safeAttachments = Array.isArray(attachments) ? attachments.slice(0, 6) : [];
    if (!cleanPrompt && safeAttachments.length === 0 && !continueFrom?.trim()) {
      res.status(400).json({ error: 'Please enter a message or attach a file.' });
      return;
    }
    if (cleanPrompt.length > 32000) {
      res.status(400).json({ error: 'Message exceeds the 32,000-character limit. Please shorten or split your request.' });
      return;
    }

    // Strict user isolation: prevent targeting another user's conversationId
    if (req.user && conversationId) {
      const existingConv = db.conversations.find((c) => c.id === conversationId);
      if (existingConv && existingConv.userId !== req.user.id) {
        res.status(403).json({ error: 'Access denied to this conversation.' });
        return;
      }
    }

    // Enforce monthly quota for signed-in users
    if (req.user) {
      const plan = getPlanById(db, req.user.planId);
      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const monthlyCount = db.usageLogs.filter(
        (log) => log.userId === req.user!.id && log.createdAt >= monthStart
      ).length;
      if (monthlyCount >= plan.monthlyMessageLimit && req.user.role !== 'admin') {
        res.status(429).json({
          error: `Monthly plan limit reached (${plan.monthlyMessageLimit} requests on ${plan.name}). Upgrade your plan via Subscriptions.`,
        });
        return;
      }
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const streamAbort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        streamAbort.abort();
      }
    });

    const effectivePersonalization: Partial<PersonalizationConfig> = {
      ...(req.user?.personalization || {}),
      ...(personalization && typeof personalization === 'object' ? personalization : {}),
    };

    let activeModel = 'gemini-4-hydrogen';
    let finalFinishReason = 'STOP';
    let wasTruncated = false;

    try {
      const chatStream = streamGeniusChat({
        prompt: cleanPrompt,
        history: Array.isArray(history) ? history : [],
        mode: mode || 'general',
        attachments: safeAttachments,
        preferredLanguage: req.user?.preferredLanguage,
        personalization: effectivePersonalization,
        voiceConversation: Boolean(voiceConversation),
        continueFrom: typeof continueFrom === 'string' ? continueFrom : undefined,
        signal: streamAbort.signal,
      });

      for await (const chunk of chatStream) {
        if (streamAbort.signal.aborted || res.writableEnded) break;
        if (chunk.model) {
          activeModel = chunk.model;
        }
        if (chunk.done) {
          finalFinishReason = chunk.finishReason || 'STOP';
          wasTruncated = Boolean(chunk.truncated);
          continue;
        }
        if (chunk.text || chunk.sources || chunk.model) {
          res.write(
            `data: ${JSON.stringify({
              text: chunk.text,
              sources: chunk.sources,
              model: activeModel,
            })}\n\n`
          );
        }
      }

      if (streamAbort.signal.aborted || res.writableEnded) {
        if (!res.writableEnded) res.end();
        return;
      }

      if (req.user) {
        const userId = req.user.id;
        const userEmail = req.user.email;
        const convId = conversationId || 'default';
        await saveDb((store) => {
          store.usageLogs.unshift({
            id: `use_${crypto.randomUUID()}`,
            userId,
            userEmail,
            feature: `chat:${mode || 'general'}`,
            model: activeModel,
            status: 'success',
            createdAt: new Date().toISOString(),
          });
          store.usageLogs = store.usageLogs.slice(0, 1000);
          for (const att of safeAttachments) {
            store.files.unshift({
              id: `fil_${crypto.randomUUID()}`,
              userId,
              conversationId: convId,
              name: att.name.slice(0, 140),
              mimeType: att.mimeType,
              sizeBytes: Math.round((att.base64Data.length * 3) / 4),
              kind: att.mimeType.startsWith('image/')
                ? 'image'
                : att.mimeType === 'application/pdf'
                  ? 'pdf'
                  : att.mimeType.startsWith('audio/')
                    ? 'audio'
                    : 'document',
              createdAt: new Date().toISOString(),
            });
          }
          store.files = store.files.slice(0, 1000);
        });
      }

      runtimeMetrics.geminiSuccessCount += 1;
      res.write(
        `data: ${JSON.stringify({
          done: true,
          finishReason: finalFinishReason,
          truncated: wasTruncated,
          model: activeModel,
        })}\n\n`
      );
      res.end();
    } catch (err) {
      if (streamAbort.signal.aborted || (err as Error).name === 'AbortError') {
        if (!res.writableEnded) res.end();
        return;
      }
      runtimeMetrics.geminiErrorCount += 1;
      const message =
        err instanceof Error
          ? err.message
          : 'GENIUS AI is temporarily unavailable. Please try again in a moment.';
      if (req.user) {
        const userId = req.user.id;
        const userEmail = req.user.email;
        await saveDb((store) => {
          store.usageLogs.unshift({
            id: `use_${crypto.randomUUID()}`,
            userId,
            userEmail,
            feature: `chat:${mode || 'general'}`,
            model: activeModel,
            status: 'error',
            createdAt: new Date().toISOString(),
          });
        });
      }
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      }
    }
  });

  // --- CONVERSATIONS & FILES PERSISTENCE ---
  app.get('/api/conversations', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const list = db.conversations
      .filter((c) => c.userId === req.user!.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ conversations: list });
  });

  app.get('/api/conversations/:id', requireAuth, (req: AuthedRequest, res) => {
    const { id } = req.params;
    const db = loadDb();
    const target = db.conversations.find((c) => c.id === id);
    if (!target) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (target.userId !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    res.json({ conversation: target });
  });

  app.post('/api/conversations', requireAuth, async (req: AuthedRequest, res) => {
    const { id, title, mode, isSaved, messages } = req.body as {
      id?: string;
      title?: string;
      mode?: ChatMode;
      isSaved?: boolean;
      messages?: ChatMessage[];
    };
    const now = new Date().toISOString();
    const convId = id && /^[a-zA-Z0-9_-]{3,80}$/.test(id) ? id : `conv_${crypto.randomUUID()}`;
    const safeMessages = Array.isArray(messages) ? messages.slice(-120) : [];
    const safeTitle = (title || 'New Conversation').trim().slice(0, 120) || 'New Conversation';

    let savedConv = null;
    await saveDb((store) => {
      const existing = store.conversations.find(
        (c) => c.id === convId && c.userId === req.user!.id
      );
      if (existing) {
        existing.title = safeTitle;
        existing.mode = mode || existing.mode;
        if (typeof isSaved === 'boolean') existing.isSaved = isSaved;
        existing.messages = safeMessages;
        existing.updatedAt = now;
        savedConv = existing;
      } else {
        const created = {
          id: convId,
          userId: req.user!.id,
          title: safeTitle,
          mode: mode || 'general',
          isSaved: Boolean(isSaved),
          messages: safeMessages,
          createdAt: now,
          updatedAt: now,
        };
        store.conversations.unshift(created);
        savedConv = created;
      }
    });

    res.status(201).json({ conversation: savedConv });
  });

  app.patch('/api/conversations/:id', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { title, isSaved, messages, mode } = req.body as {
      title?: string;
      isSaved?: boolean;
      messages?: ChatMessage[];
      mode?: ChatMode;
    };

    const db = loadDb();
    const target = db.conversations.find((c) => c.id === id);
    if (!target) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (target.userId !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    let updated = null;
    await saveDb((store) => {
      const item = store.conversations.find((c) => c.id === id && c.userId === req.user!.id);
      if (!item) return;
      if (typeof title === 'string' && title.trim()) item.title = title.trim().slice(0, 120);
      if (typeof isSaved === 'boolean') item.isSaved = isSaved;
      if (mode) item.mode = mode;
      if (Array.isArray(messages)) item.messages = messages.slice(-120);
      item.updatedAt = new Date().toISOString();
      updated = item;
    });

    res.json({ conversation: updated });
  });

  app.delete('/api/conversations/:id', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const db = loadDb();
    const target = db.conversations.find((c) => c.id === id);
    if (!target) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }
    if (target.userId !== req.user!.id) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    await saveDb((store) => {
      store.conversations = store.conversations.filter(
        (c) => !(c.id === id && c.userId === req.user!.id)
      );
    });
    res.json({ ok: true });
  });

  app.get('/api/files', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const userFiles = db.files
      .filter((f) => f.userId === req.user!.id)
      .slice(0, 100);
    res.json({ files: userFiles });
  });

  // --- AI TOOLS SUITE & AUDIO/TTS ---
  app.post('/api/tools/run', async (req: AuthedRequest, res) => {
    if (!isGeminiConfigured()) {
      res.status(503).json({
        error: 'Gemini AI key is not configured. Please add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const { toolId, prompt, options, attachments } = req.body as {
      toolId: ToolId;
      prompt: string;
      options?: Record<string, string>;
      attachments?: InputAttachmentPart[];
    };

    if (!toolId || (!prompt?.trim() && (!attachments || attachments.length === 0))) {
      res.status(400).json({ error: 'Tool ID and prompt or attachment are required.' });
      return;
    }

    try {
      const result = await runGeniusTool({
        toolId,
        prompt: prompt || 'Analyze the attached file.',
        options,
        attachments: Array.isArray(attachments) ? attachments.slice(0, 4) : [],
      });

      if (req.user) {
        const userId = req.user.id;
        const userEmail = req.user.email;
        await saveDb((store) => {
          store.usageLogs.unshift({
            id: `use_${crypto.randomUUID()}`,
            userId,
            userEmail,
            feature: `tool:${toolId}`,
            model: result.model,
            status: 'success',
            createdAt: new Date().toISOString(),
          });
          store.usageLogs = store.usageLogs.slice(0, 1000);
        });
      }

      res.json({ output: result.output, sources: result.sources });
    } catch (err) {
      const status = err instanceof GeminiServiceError ? err.statusCode : 503;
      const message =
        err instanceof Error
          ? err.message
          : 'GENIUS AI is temporarily unavailable. Please try again shortly.';
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/transcribe', async (req: AuthedRequest, res) => {
    if (!isGeminiConfigured()) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured.' });
      return;
    }
    const { base64Audio, mimeType } = req.body as { base64Audio?: string; mimeType?: string };
    if (!base64Audio) {
      res.status(400).json({ error: 'Audio data is required.' });
      return;
    }
    try {
      const result = await transcribeAudioBase64(base64Audio, mimeType || 'audio/webm');
      if (req.user) {
        const userId = req.user.id;
        const userEmail = req.user.email;
        await saveDb((store) => {
          store.usageLogs.unshift({
            id: `use_${crypto.randomUUID()}`,
            userId,
            userEmail,
            feature: 'audio:transcribe',
            model: result.model,
            status: 'success',
            createdAt: new Date().toISOString(),
          });
        });
      }
      res.json({ transcript: result.transcript });
    } catch (err) {
      const status = err instanceof GeminiServiceError ? err.statusCode : 503;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Audio transcription is temporarily unavailable.',
      });
    }
  });

  app.post('/api/gemini/tts', async (req: AuthedRequest, res) => {
    if (!isGeminiConfigured()) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured.' });
      return;
    }
    const { text, voiceName } = req.body as { text?: string; voiceName?: string };
    if (!text?.trim()) {
      res.status(400).json({ error: 'Text is required for speech synthesis.' });
      return;
    }
    try {
      const audio = await synthesizeSpeechBase64(text, voiceName || 'Kore');
      if (req.user) {
        const userId = req.user.id;
        const userEmail = req.user.email;
        await saveDb((store) => {
          store.usageLogs.unshift({
            id: `use_${crypto.randomUUID()}`,
            userId,
            userEmail,
            feature: 'audio:tts',
            model: 'gemini-3.8-flash-lite-tts',
            status: 'success',
            createdAt: new Date().toISOString(),
          });
        });
      }
      res.json(audio);
    } catch (err) {
      const status = err instanceof GeminiServiceError ? err.statusCode : 503;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Text-to-speech is temporarily unavailable.',
      });
    }
  });

  // --- M-PESA PAYMENTS & RECEIPTS ---
  app.get('/api/search', requireAuth, (req: AuthedRequest, res) => {
    const query = String(req.query.q || '').trim();
    const needle = query.toLowerCase();
    if (needle.length < 2) {
      res.json({ query, total: 0, results: [] });
      return;
    }
    const db = loadDb();
    const userId = req.user!.id;
    type Hit = { type: 'conversation' | 'file' | 'note' | 'project'; id: string; title: string; snippet: string; updatedAt: string };
    const results: Hit[] = [];

    const snippet = (text: string) => {
      const idx = text.toLowerCase().indexOf(needle);
      if (idx < 0) return text.slice(0, 140).trim();
      const start = Math.max(0, idx - 50);
      const end = Math.min(text.length, idx + needle.length + 90);
      return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
    };

    for (const conversation of db.conversations) {
      if (conversation.userId !== userId) continue;
      const hit = conversation.messages.find((m) => (m.content || '').toLowerCase().includes(needle));
      if (conversation.title.toLowerCase().includes(needle) || hit) {
        results.push({
          type: 'conversation',
          id: conversation.id,
          title: conversation.title || 'Untitled conversation',
          snippet: hit ? snippet(hit.content) : 'Title match',
          updatedAt: conversation.updatedAt || conversation.createdAt,
        });
      }
    }

    for (const file of db.files) {
      if (file.userId !== userId) continue;
      if (file.name.toLowerCase().includes(needle)) {
        results.push({
          type: 'file',
          id: file.id,
          title: file.name,
          snippet: `${file.kind} · ${(file.sizeBytes / 1024).toFixed(0)} KB`,
          updatedAt: file.createdAt,
        });
      }
    }

    for (const note of db.notes) {
      if (note.userId !== userId) continue;
      if (note.title.toLowerCase().includes(needle) || note.content.toLowerCase().includes(needle)) {
        results.push({
          type: 'note',
          id: note.id,
          title: note.title || 'Untitled note',
          snippet: snippet(note.content || note.title),
          updatedAt: note.updatedAt || note.createdAt,
        });
      }
    }

    for (const project of db.projects) {
      if (project.userId !== userId) continue;
      const taskHit = (project.tasks || []).find((t) => (t.title || '').toLowerCase().includes(needle));
      if (
        project.name.toLowerCase().includes(needle) ||
        (project.description || '').toLowerCase().includes(needle) ||
        taskHit
      ) {
        results.push({
          type: 'project',
          id: project.id,
          title: project.name || 'Untitled project',
          snippet: taskHit ? `Task: ${taskHit.title}` : snippet(project.description || project.name),
          updatedAt: project.updatedAt || project.createdAt,
        });
      }
    }

    results.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    res.json({ query, total: results.length, results: results.slice(0, 40) });
  });

  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const prefs = resolveNotificationPreferences(req.user!.notificationPreferences);
    const feed = buildNotificationFeed(
      req.user!.id,
      { payments: db.payments, securityEvents: db.securityEvents, userEmail: req.user!.email },
      prefs
    );
    const readAt = req.user!.notificationReadAt || null;
    res.json({
      notifications: applyReadState(feed, readAt),
      unread: countUnread(feed, readAt),
      preferences: prefs,
      readAt,
    });
  });

  app.post('/api/notifications/read', requireAuth, async (req: AuthedRequest, res) => {
    const readAt = new Date().toISOString();
    await saveDb((store) => {
      const stored = store.users.find((u) => u.id === req.user!.id);
      if (stored) stored.notificationReadAt = readAt;
    });
    res.json({ ok: true, readAt });
  });

  app.put('/api/notifications/preferences', requireAuth, async (req: AuthedRequest, res) => {
    const incoming = (req.body || {}) as Partial<NotificationPreferences>;
    const preferences = resolveNotificationPreferences({
      ...req.user!.notificationPreferences,
      ...incoming,
    });
    await saveDb((store) => {
      const stored = store.users.find((u) => u.id === req.user!.id);
      if (stored) stored.notificationPreferences = preferences;
    });
    res.json({ preferences });
  });

  app.get('/api/payments/my', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const payments = db.payments
      .filter((p) => p.userId === req.user!.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ payments });
  });

  // Saved M-Pesa payment number (separate from the login phone number).
  app.get('/api/account/payment-phone', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const stored = (user.paymentPhoneNumber || '').trim();
    const check = stored ? validateKenyanPhone(stored) : null;
    res.json({
      paymentPhoneNumber: check?.ok ? check.e164 : null,
      display: check?.ok ? check.display : null,
      masked: check?.ok ? check.masked : null,
      loginPhoneMasked: user.phoneNumber ? maskPhone(normalizeKenyanPhone(user.phoneNumber)) : null,
    });
  });

  app.put('/api/account/payment-phone', requireAuth, async (req: AuthedRequest, res) => {
    const { phoneNumber } = req.body as { phoneNumber?: string };
    const check = validateKenyanPhone(phoneNumber || '');
    if (!check.ok) {
      res.status(400).json({ error: check.reason });
      return;
    }
    const now = new Date().toISOString();
    await saveDb((store) => {
      const target = store.users.find((u) => u.id === req.user!.id);
      if (!target) return;
      target.paymentPhoneNumber = check.e164;
      target.updatedAt = now;
    });
    res.json({
      message: 'M-Pesa payment number saved.',
      paymentPhoneNumber: check.e164,
      display: check.display,
      masked: check.masked,
    });
  });

  // Refund requests are recorded for review; Daraja reversals are executed by
  // the business, so this never claims that money has been returned.
  app.post('/api/payments/:id/refund-request', requireAuth, async (req: AuthedRequest, res) => {
    const { reason } = req.body as { reason?: string };
    const outcome: { status: number; body: Record<string, unknown> } = {
      status: 500,
      body: { error: 'Refund request could not be recorded.' },
    };

    await saveDb((store) => {
      const payment = store.payments.find(
        (p) => p.id === req.params.id && p.userId === req.user!.id
      );
      if (!payment) {
        outcome.status = 404;
        outcome.body = { error: 'Payment not found.' };
        return;
      }
      if (payment.status !== 'verified') {
        outcome.status = 400;
        outcome.body = { error: 'Only a verified payment can be refunded.' };
        return;
      }
      if (payment.refundStatus === 'requested') {
        outcome.status = 409;
        outcome.body = {
          error: 'A refund for this payment is already under review.',
          payment,
        };
        return;
      }
      payment.refundStatus = 'requested';
      payment.refundReason = (reason || '').trim().slice(0, 500);
      payment.refundRequestedAt = new Date().toISOString();
      outcome.status = 202;
      outcome.body = {
        payment,
        message:
          'Refund request recorded for review. M-Pesa reversals must be approved and executed from the business Daraja account, so no money has been returned yet.',
      };
    });

    res.status(outcome.status).json(outcome.body);
  });

  app.post('/api/payments/mpesa/submit', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { planId, phoneNumber, mpesaCode } = req.body as {
      planId?: PlanId;
      phoneNumber?: string;
      mpesaCode?: string;
    };

    const db = loadDb();
    const plan = db.plans.find((p) => p.id === planId && p.isActive);
    if (!plan || plan.monthlyPriceKes === null || plan.monthlyPriceKes <= 0) {
      res.status(400).json({ error: 'Select a valid paid Kenyan M-Pesa subscription plan.' });
      return;
    }

    const phoneCheck = validateKenyanPhone(
      (phoneNumber || '').trim() || user.paymentPhoneNumber || ''
    );
    if (!phoneCheck.ok) {
      res.status(400).json({ error: phoneCheck.reason });
      return;
    }
    const cleanPhone = phoneCheck.msisdn;

    const cleanCode = (mpesaCode || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(cleanCode)) {
      res.status(400).json({
        error: 'Enter a valid 10-character M-Pesa transaction confirmation code (e.g. UBK74M92PQ).',
      });
      return;
    }

    if (findPaymentByCode(db.payments, cleanCode)) {
      res.status(409).json({
        error: 'This M-Pesa transaction code has already been submitted.',
      });
      return;
    }

    const payment = {
      id: `pay_${crypto.randomUUID()}`,
      userId: user.id,
      userName: user.fullName,
      userEmail: user.email,
      planId: plan.id,
      planName: plan.name,
      amountKes: plan.monthlyPriceKes,
      phoneNumber: `+${cleanPhone}`,
      mpesaCode: cleanCode,
      method: 'manual_code' as const,
      status: 'pending_verification' as const,
      receiptNumber: null,
      adminNote: '',
      verifiedBy: null,
      createdAt: new Date().toISOString(),
      verifiedAt: null,
    };

    await saveDb((store) => {
      store.payments.unshift(payment);
      // Remember the number the customer actually used, so the next charge
      // pre-fills it instead of asking again.
      const owner = store.users.find((u) => u.id === user.id);
      if (owner && !samePhoneNumber(owner.paymentPhoneNumber || '', cleanPhone)) {
        owner.paymentPhoneNumber = `+${cleanPhone}`;
        owner.updatedAt = new Date().toISOString();
      }
    });

    res.status(201).json({
      payment,
      message:
        'M-Pesa transaction code recorded as Pending Verification. Your plan will activate once verified.',
    });
  });

  app.post('/api/payments/mpesa/stk-push', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { planId, phoneNumber } = req.body as { planId?: PlanId; phoneNumber?: string };

    const key = process.env.MPESA_CONSUMER_KEY?.trim();
    const secret = process.env.MPESA_CONSUMER_SECRET?.trim();
    const shortcode = process.env.MPESA_SHORTCODE?.trim();
    const passkey = process.env.MPESA_PASSKEY?.trim();
    const callbackUrl =
      process.env.MPESA_CALLBACK_URL?.trim() ||
      (process.env.APP_URL ? `${process.env.APP_URL}/api/payments/mpesa/callback` : '');
    const env = process.env.MPESA_ENV?.trim() === 'production' ? 'production' : 'sandbox';

    if (!key || !secret || !shortcode || !passkey || !callbackUrl) {
      res.status(503).json({
        error:
          'Safaricom Daraja STK Push requires MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, MPESA_PASSKEY, and MPESA_CALLBACK_URL in Settings > Secrets. Use manual M-Pesa transaction code submission in the meantime.',
        requiresConfiguration: [
          'MPESA_CONSUMER_KEY',
          'MPESA_CONSUMER_SECRET',
          'MPESA_SHORTCODE',
          'MPESA_PASSKEY',
          'MPESA_CALLBACK_URL',
        ],
      });
      return;
    }

    const db = loadDb();
    const plan = db.plans.find((p) => p.id === planId && p.isActive);
    const planAmountKes = plan?.monthlyPriceKes ?? 0;
    if (!plan || !isPlanPayable(plan) || planAmountKes <= 0) {
      res.status(400).json({ error: 'Select a valid paid plan for STK Push.' });
      return;
    }

    // Never ask a customer to pay twice for the same plan while the first
    // PIN prompt is still outstanding.
    const pendingDuplicate = findPendingPaymentForPlan(db.payments, user.id, plan.id);
    if (pendingDuplicate) {
      res.status(409).json({
        error: `An M-Pesa request for ${plan.name} is already waiting for your PIN. Complete it on your phone, or wait a few minutes before trying again.`,
        payment: pendingDuplicate,
        statusLabel: describePaymentStatus(pendingDuplicate.status),
      });
      return;
    }

    const requestedPhone =
      (phoneNumber || '').trim() || user.paymentPhoneNumber || user.phoneNumber || '';
    const phoneCheck = validateKenyanPhone(requestedPhone);
    if (!phoneCheck.ok) {
      res.status(400).json({ error: phoneCheck.reason });
      return;
    }
    const cleanPhone = phoneCheck.msisdn;

    try {
      const baseUrl =
        env === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
      const auth = Buffer.from(`${key}:${secret}`).toString('base64');
      const tokenResp = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
        headers: { Authorization: `Basic ${auth}` },
      });
      if (!tokenResp.ok) {
        throw new Error(`Daraja OAuth failed (${tokenResp.status}).`);
      }
      const tokenData = (await tokenResp.json()) as { access_token?: string };
      if (!tokenData.access_token) {
        throw new Error('Daraja OAuth did not return an access token.');
      }

      const timestamp = darajaTimestamp();
      const password = darajaPassword(shortcode, passkey, timestamp);

      const stkResp = await fetch(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          BusinessShortCode: shortcode,
          Password: password,
          Timestamp: timestamp,
          TransactionType: 'CustomerPayBillOnline',
          Amount: planAmountKes,
          PartyA: cleanPhone,
          PartyB: shortcode,
          PhoneNumber: cleanPhone,
          CallBackURL: callbackUrl,
          AccountReference: `GENIUS-${plan.id.toUpperCase()}`,
          TransactionDesc: `GENIUS AI ${plan.name} Monthly`,
        }),
      });
      const stkData = (await stkResp.json()) as {
        CheckoutRequestID?: string;
        CustomerMessage?: string;
        errorMessage?: string;
      };
      if (!stkResp.ok || !stkData.CheckoutRequestID) {
        throw new Error(stkData.errorMessage || 'Safaricom Daraja STK Push rejected.');
      }

      const payment = {
        id: `pay_${crypto.randomUUID()}`,
        userId: user.id,
        userName: user.fullName,
        userEmail: user.email,
        planId: plan.id,
        planName: plan.name,
        amountKes: planAmountKes,
        phoneNumber: `+${cleanPhone}`,
        mpesaCode: 'STK-PENDING',
        method: 'daraja_stk' as const,
        checkoutRequestId: stkData.CheckoutRequestID,
        status: 'pending_verification' as const,
        receiptNumber: null,
        adminNote: stkData.CustomerMessage || 'Awaiting M-Pesa PIN prompt completion.',
        verifiedBy: null,
        createdAt: new Date().toISOString(),
        verifiedAt: null,
      };

      await saveDb((store) => {
        store.payments.unshift(payment);
        const owner = store.users.find((u) => u.id === user.id);
        if (owner && !samePhoneNumber(owner.paymentPhoneNumber || '', cleanPhone)) {
          owner.paymentPhoneNumber = `+${cleanPhone}`;
          owner.updatedAt = new Date().toISOString();
        }
      });

      res.status(201).json({
        payment,
        message: stkData.CustomerMessage || 'STK Push sent to your phone. Enter M-Pesa PIN.',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Daraja STK Push request failed.',
      });
    }
  });

  // Real Safaricom Daraja Callback Webhook
  app.post('/api/payments/mpesa/callback', async (req, res) => {
    const stkCallback = req.body?.Body?.stkCallback as
      | {
          CheckoutRequestID?: string;
          ResultCode?: number;
          ResultDesc?: string;
          CallbackMetadata?: { Item?: Array<{ Name?: string; Value?: string | number }> };
        }
      | undefined;

    if (!stkCallback?.CheckoutRequestID) {
      res.status(400).json({ error: 'Invalid Daraja callback payload.' });
      return;
    }

    await saveDb((store) => {
      const payment = store.payments.find(
        (p) => p.checkoutRequestId === stkCallback.CheckoutRequestID
      );
      if (!payment) return;

      // Amount verification, underpayment rejection and idempotency all live in
      // server/payments.ts and are covered by tests/unit/payments.test.ts.
      const decision = decideStkCallback(payment, stkCallback);
      if (decision.action === 'ignore') return;

      const now = new Date().toISOString();

      if (decision.action === 'reject') {
        payment.status = 'rejected';
        payment.adminNote = decision.note;
        payment.verifiedAt = now;
        return;
      }

      payment.status = 'verified';
      payment.amountKes = decision.amountKes;
      if (decision.receipt) payment.mpesaCode = decision.receipt;
      payment.receiptNumber = nextReceiptNumber(store.payments);
      payment.verifiedBy = 'Safaricom Daraja Callback';
      payment.verifiedAt = now;
      payment.adminNote = decision.note;

      const targetUser = store.users.find((u) => u.id === payment.userId);
      if (targetUser) {
        targetUser.planId = payment.planId;
        targetUser.planStatus = 'active';
        targetUser.planExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        targetUser.updatedAt = now;
      }
    });

    res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
  });

  app.post('/api/payments/international/checkout', requireAuth, async (_req: AuthedRequest, res) => {
    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeKey) {
      res.status(503).json({
        error:
          'International card & Stripe checkout is disabled until STRIPE_SECRET_KEY is configured in Settings > Secrets. Please use Kenyan M-Pesa billing or submit an Enterprise invoice request.',
        requiresConfiguration: ['STRIPE_SECRET_KEY'],
      });
      return;
    }
    res.status(501).json({
      error: 'Stripe checkout session webhook routing requires live webhook secret registration.',
    });
  });

  // --- SUPPORT & ENTERPRISE QUOTES ---
  app.get('/api/support/my', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const tickets = db.tickets
      .filter((t) => t.userId === req.user!.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ tickets });
  });

  app.post('/api/support', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { subject, category, message } = req.body as Record<string, string>;
    if (!subject?.trim() || !message?.trim()) {
      res.status(400).json({ error: 'Subject and message are required.' });
      return;
    }
    const now = new Date().toISOString();
    const ticket = {
      id: `tkt_${crypto.randomUUID()}`,
      userId: user.id,
      userName: user.fullName,
      userEmail: user.email,
      subject: subject.trim().slice(0, 140),
      category: (['billing', 'technical', 'enterprise', 'general'].includes(category)
        ? category
        : 'general') as 'billing' | 'technical' | 'enterprise' | 'general',
      message: message.trim().slice(0, 2000),
      status: 'open' as const,
      adminReply: '',
      createdAt: now,
      updatedAt: now,
    };
    await saveDb((store) => {
      store.tickets.unshift(ticket);
    });
    res.status(201).json({ ticket });
  });

  // --- PERSONAL WORKSPACE: NOTES & PROJECTS ---
  app.get('/api/workspace/notes', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const notes = db.notes
      .filter((n) => n.userId === req.user!.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ notes });
  });

  app.post('/api/workspace/notes', requireAuth, async (req: AuthedRequest, res) => {
    const { title, content, tags, projectId } = req.body as {
      title?: string;
      content?: string;
      tags?: string[];
      projectId?: string;
    };
    if (!title?.trim() || !content?.trim()) {
      res.status(400).json({ error: 'Note title and content are required.' });
      return;
    }
    const now = new Date().toISOString();
    const note = {
      id: `note_${crypto.randomUUID()}`,
      userId: req.user!.id,
      projectId: projectId?.trim() || undefined,
      title: title.trim().slice(0, 120),
      content: content.trim().slice(0, 25000),
      tags: Array.isArray(tags)
        ? tags.map((t) => String(t).trim().slice(0, 24)).filter(Boolean).slice(0, 8)
        : [],
      createdAt: now,
      updatedAt: now,
    };
    await saveDb((store) => {
      store.notes.unshift(note);
    });
    res.status(201).json({ note });
  });

  app.patch('/api/workspace/notes/:id', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { title, content, tags, projectId } = req.body as {
      title?: string;
      content?: string;
      tags?: string[];
      projectId?: string;
    };
    let updated = null;
    await saveDb((store) => {
      const target = store.notes.find((n) => n.id === id && n.userId === req.user!.id);
      if (!target) return;
      if (typeof title === 'string' && title.trim()) target.title = title.trim().slice(0, 120);
      if (typeof content === 'string' && content.trim()) target.content = content.trim().slice(0, 25000);
      if (Array.isArray(tags)) {
        target.tags = tags.map((t) => String(t).trim().slice(0, 24)).filter(Boolean).slice(0, 8);
      }
      if (projectId !== undefined) target.projectId = projectId?.trim() || undefined;
      target.updatedAt = new Date().toISOString();
      updated = target;
    });
    if (!updated) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    res.json({ note: updated });
  });

  app.delete('/api/workspace/notes/:id', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const db = loadDb();
    const exists = db.notes.some((n) => n.id === id && n.userId === req.user!.id);
    if (!exists) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    await saveDb((store) => {
      store.notes = store.notes.filter((n) => !(n.id === id && n.userId === req.user!.id));
    });
    res.json({ ok: true });
  });

  app.get('/api/workspace/projects', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const projects = db.projects
      .filter((p) => p.userId === req.user!.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ projects });
  });

  app.post('/api/workspace/projects', requireAuth, async (req: AuthedRequest, res) => {
    const { name, description, tasks } = req.body as {
      name?: string;
      description?: string;
      tasks?: Array<{ id?: string; title: string; done?: boolean }>;
    };
    if (!name?.trim()) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }
    const now = new Date().toISOString();
    const project = {
      id: `prj_${crypto.randomUUID()}`,
      userId: req.user!.id,
      name: name.trim().slice(0, 100),
      description: (description || '').trim().slice(0, 500),
      tasks: Array.isArray(tasks)
        ? tasks
            .filter((t) => t?.title?.trim())
            .slice(0, 50)
            .map((t) => ({
              id: t.id || `tsk_${crypto.randomUUID().slice(0, 8)}`,
              title: t.title.trim().slice(0, 180),
              done: Boolean(t.done),
            }))
        : [],
      createdAt: now,
      updatedAt: now,
    };
    await saveDb((store) => {
      store.projects.unshift(project);
    });
    res.status(201).json({ project });
  });

  app.patch('/api/workspace/projects/:id', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { name, description, tasks } = req.body as {
      name?: string;
      description?: string;
      tasks?: Array<{ id?: string; title: string; done?: boolean }>;
    };
    let updated = null;
    await saveDb((store) => {
      const target = store.projects.find((p) => p.id === id && p.userId === req.user!.id);
      if (!target) return;
      if (typeof name === 'string' && name.trim()) target.name = name.trim().slice(0, 100);
      if (typeof description === 'string') target.description = description.trim().slice(0, 500);
      if (Array.isArray(tasks)) {
        target.tasks = tasks
          .filter((t) => t?.title?.trim())
          .slice(0, 50)
          .map((t) => ({
            id: t.id || `tsk_${crypto.randomUUID().slice(0, 8)}`,
            title: t.title.trim().slice(0, 180),
            done: Boolean(t.done),
          }));
      }
      target.updatedAt = new Date().toISOString();
      updated = target;
    });
    if (!updated) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project: updated });
  });

  app.delete('/api/workspace/projects/:id', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const db = loadDb();
    const exists = db.projects.some((p) => p.id === id && p.userId === req.user!.id);
    if (!exists) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    await saveDb((store) => {
      store.projects = store.projects.filter((p) => !(p.id === id && p.userId === req.user!.id));
    });
    res.json({ ok: true });
  });

  // --- LEARNING CENTRE: QUIZZES & PROGRESS TRACKING ---
  app.post('/api/learning/quiz', async (req: AuthedRequest, res) => {
    if (!isGeminiConfigured()) {
      res.status(503).json({ error: 'GEMINI_API_KEY is not configured.' });
      return;
    }
    const { topic, level, count } = req.body as {
      topic?: string;
      level?: string;
      count?: number;
    };
    if (!topic?.trim()) {
      res.status(400).json({ error: 'Enter a subject or topic to generate a practice quiz.' });
      return;
    }
    try {
      const quiz = await generateInteractiveQuiz({
        topic: topic.trim().slice(0, 180),
        level: (level || 'University / College').trim().slice(0, 60),
        count: typeof count === 'number' ? count : 5,
      });
      runtimeMetrics.geminiSuccessCount += 1;
      if (req.user) {
        const u = req.user;
        await saveDb((store) => {
          store.usageLogs.unshift({
            id: `use_${crypto.randomUUID()}`,
            userId: u.id,
            userEmail: u.email,
            feature: 'learning:quiz',
            model: quiz.model,
            status: 'success',
            createdAt: new Date().toISOString(),
          });
        });
      }
      res.json(quiz);
    } catch (err) {
      runtimeMetrics.geminiErrorCount += 1;
      const status = err instanceof GeminiServiceError ? err.statusCode : 503;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Quiz generation is temporarily unavailable.',
      });
    }
  });

  app.get('/api/learning/progress', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const progress = db.learningProgress
      .filter((l) => l.userId === req.user!.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ progress });
  });

  app.post('/api/learning/progress', requireAuth, async (req: AuthedRequest, res) => {
    const { topic, level, correctAnswers, totalQuestions } = req.body as {
      topic?: string;
      level?: string;
      correctAnswers?: number;
      totalQuestions?: number;
    };
    if (!topic?.trim() || typeof correctAnswers !== 'number' || typeof totalQuestions !== 'number' || totalQuestions <= 0) {
      res.status(400).json({ error: 'Valid topic and quiz score counts are required.' });
      return;
    }
    const cleanTopic = topic.trim().slice(0, 140);
    const cleanLevel = (level || 'General').trim().slice(0, 60);
    const scorePct = Math.min(100, Math.max(0, Math.round((correctAnswers / totalQuestions) * 100)));
    const now = new Date().toISOString();

    let savedRecord = null;
    await saveDb((store) => {
      const existing = store.learningProgress.find(
        (l) => l.userId === req.user!.id && l.topic.toLowerCase() === cleanTopic.toLowerCase()
      );
      if (existing) {
        existing.level = cleanLevel;
        existing.quizzesTaken += 1;
        existing.correctAnswers += Math.max(0, correctAnswers);
        existing.totalQuestions += Math.max(1, totalQuestions);
        existing.lastScorePct = scorePct;
        existing.updatedAt = now;
        savedRecord = existing;
      } else {
        const created = {
          id: `lrn_${crypto.randomUUID()}`,
          userId: req.user!.id,
          topic: cleanTopic,
          level: cleanLevel,
          quizzesTaken: 1,
          correctAnswers: Math.max(0, correctAnswers),
          totalQuestions: Math.max(1, totalQuestions),
          lastScorePct: scorePct,
          updatedAt: now,
        };
        store.learningProgress.unshift(created);
        savedRecord = created;
      }
    });

    res.status(201).json({ progress: savedRecord });
  });

  // --- BUSINESS ECOSYSTEM: TEAM WORKSPACES & DEVELOPER API ---
  app.get('/api/workspaces', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const workspaces = db.workspaces.filter(
      (w) => w.ownerId === req.user!.id || w.members.some((m) => m.email === req.user!.email)
    );
    res.json({ workspaces });
  });

  app.post('/api/workspaces', requireAuth, async (req: AuthedRequest, res) => {
    const { name, description } = req.body as { name?: string; description?: string };
    if (!name?.trim()) {
      res.status(400).json({ error: 'Workspace name is required.' });
      return;
    }
    const now = new Date().toISOString();
    const workspace = {
      id: `ws_${crypto.randomUUID()}`,
      ownerId: req.user!.id,
      name: name.trim().slice(0, 100),
      description: (description || '').trim().slice(0, 400),
      members: [
        {
          email: req.user!.email,
          role: 'owner' as const,
          joinedAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    await saveDb((store) => {
      store.workspaces.unshift(workspace);
    });
    res.status(201).json({ workspace });
  });

  app.post('/api/workspaces/:id/members', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const { email, role } = req.body as { email?: string; role?: 'editor' | 'viewer' };
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      res.status(400).json({ error: 'Valid team member email is required.' });
      return;
    }
    let updated = null;
    await saveDb((store) => {
      const ws = store.workspaces.find((w) => w.id === id && w.ownerId === req.user!.id);
      if (!ws) return;
      if (!ws.members.some((m) => m.email === cleanEmail)) {
        ws.members.push({
          email: cleanEmail,
          role: role === 'viewer' ? 'viewer' : 'editor',
          joinedAt: new Date().toISOString(),
        });
        ws.updatedAt = new Date().toISOString();
      }
      updated = ws;
    });
    if (!updated) {
      res.status(404).json({ error: 'Workspace not found or you are not the owner.' });
      return;
    }
    res.json({ workspace: updated });
  });

  app.delete('/api/workspaces/:id', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const db = loadDb();
    const exists = db.workspaces.some((w) => w.id === id && w.ownerId === req.user!.id);
    if (!exists) {
      res.status(404).json({ error: 'Workspace not found or access denied.' });
      return;
    }
    await saveDb((store) => {
      store.workspaces = store.workspaces.filter((w) => !(w.id === id && w.ownerId === req.user!.id));
    });
    res.json({ ok: true });
  });

  app.get('/api/developer/keys', requireAuth, (req: AuthedRequest, res) => {
    const db = loadDb();
    const keys = db.apiKeys
      .filter((k) => k.userId === req.user!.id)
      .map(sanitizeApiKey)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ keys });
  });

  app.post('/api/developer/keys', requireAuth, async (req: AuthedRequest, res) => {
    const { name } = req.body as { name?: string };
    const cleanName = (name || '').trim().slice(0, 80);
    if (!cleanName) {
      res.status(400).json({ error: 'API key label is required.' });
      return;
    }
    const rawKey = `sk_genius_${crypto.randomBytes(20).toString('hex')}`;
    const keyHash = hashApiKey(rawKey);
    const keyPrefix = `${rawKey.slice(0, 16)}...`;
    const now = new Date().toISOString();
    const record = {
      id: `key_${crypto.randomUUID()}`,
      userId: req.user!.id,
      name: cleanName,
      keyPrefix,
      keyHash,
      scopes: ['chat:write'],
      lastUsedAt: null,
      createdAt: now,
    };
    await saveDb((store) => {
      store.apiKeys.unshift(record);
      store.securityEvents.unshift({
        id: `sec_${crypto.randomUUID()}`,
        type: 'API_KEY_CREATED',
        actorEmail: req.user!.email,
        detail: `Developer API key "${cleanName}" (${keyPrefix}) created.`,
        createdAt: now,
      });
    });
    res.status(201).json({ apiKey: sanitizeApiKey(record), rawKey });
  });

  app.delete('/api/developer/keys/:id', requireAuth, async (req: AuthedRequest, res) => {
    const { id } = req.params;
    const db = loadDb();
    const target = db.apiKeys.find((k) => k.id === id && k.userId === req.user!.id);
    if (!target) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }
    await saveDb((store) => {
      store.apiKeys = store.apiKeys.filter((k) => !(k.id === id && k.userId === req.user!.id));
      store.securityEvents.unshift({
        id: `sec_${crypto.randomUUID()}`,
        type: 'API_KEY_REVOKED',
        actorEmail: req.user!.email,
        detail: `Developer API key "${target.name}" revoked.`,
        createdAt: new Date().toISOString(),
      });
    });
    res.json({ ok: true });
  });

  // External Developer API Endpoint authenticated via Bearer sk_genius_...
  app.post('/api/v1/chat', async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer sk_genius_')) {
      res.status(401).json({ error: 'Valid GENIUS AI Developer API key required (Bearer sk_genius_...).' });
      return;
    }
    const rawKey = authHeader.slice(7).trim();
    const keyHash = hashApiKey(rawKey);
    const db = loadDb();
    const keyRecord = db.apiKeys.find((k) => k.keyHash === keyHash);
    if (!keyRecord) {
      res.status(401).json({ error: 'Invalid or revoked Developer API key.' });
      return;
    }
    const owner = db.users.find((u) => u.id === keyRecord.userId);
    if (!owner || owner.planStatus === 'suspended') {
      res.status(403).json({ error: 'Owning account is inactive or suspended.' });
      return;
    }
    const plan = getPlanById(db, owner.planId);
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const monthlyCount = db.usageLogs.filter(
      (log) => log.userId === owner.id && log.createdAt >= monthStart
    ).length;
    if (monthlyCount >= plan.monthlyMessageLimit && owner.role !== 'admin') {
      res.status(429).json({
        error: `Monthly API quota reached (${plan.monthlyMessageLimit} requests on ${plan.name} plan).`,
      });
      return;
    }

    const { prompt, mode, systemInstruction } = req.body as {
      prompt?: string;
      mode?: ChatMode;
      systemInstruction?: string;
    };
    if (!prompt?.trim()) {
      res.status(400).json({ error: 'prompt is required.' });
      return;
    }

    try {
      const result = await runSinglePrompt({
        prompt: prompt.trim().slice(0, 12000),
        mode,
        systemInstruction: systemInstruction?.trim().slice(0, 1000),
      });
      runtimeMetrics.geminiSuccessCount += 1;
      const stamp = new Date().toISOString();
      await saveDb((store) => {
        const storedKey = store.apiKeys.find((k) => k.id === keyRecord.id);
        if (storedKey) storedKey.lastUsedAt = stamp;
        store.usageLogs.unshift({
          id: `use_${crypto.randomUUID()}`,
          userId: owner.id,
          userEmail: owner.email,
          feature: `api:v1:chat`,
          model: result.model,
          status: 'success',
          createdAt: stamp,
        });
      });
      res.json({
        reply: result.reply,
        model: result.model,
        usage: { monthlyUsed: monthlyCount + 1, monthlyLimit: plan.monthlyMessageLimit },
      });
    } catch (err) {
      runtimeMetrics.geminiErrorCount += 1;
      const status = err instanceof GeminiServiceError ? err.statusCode : 503;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'GENIUS AI API temporarily unavailable.',
      });
    }
  });

  // --- TRUST & SAFETY CONTENT REPORTING ---
  app.post('/api/reports', requireAuth, async (req: AuthedRequest, res) => {
    const { conversationId, messageId, reason, details, excerpt } = req.body as {
      conversationId?: string;
      messageId?: string;
      reason?: 'inaccurate' | 'harmful' | 'privacy' | 'bias' | 'other';
      details?: string;
      excerpt?: string;
    };
    const validReasons = ['inaccurate', 'harmful', 'privacy', 'bias', 'other'];
    const safeReason = reason && validReasons.includes(reason) ? reason : 'other';
    const now = new Date().toISOString();
    const report = {
      id: `rep_${crypto.randomUUID()}`,
      userId: req.user!.id,
      userEmail: req.user!.email,
      conversationId: (conversationId || 'unknown').slice(0, 80),
      messageId: (messageId || 'unknown').slice(0, 80),
      reason: safeReason,
      details: (details || '').trim().slice(0, 1200),
      excerpt: (excerpt || '').trim().slice(0, 400),
      status: 'open' as const,
      adminNotes: '',
      createdAt: now,
      updatedAt: now,
    };
    await saveDb((store) => {
      store.reports.unshift(report);
    });
    res.status(201).json({ report, message: 'Thank you. Your Trust & Safety report has been logged for review.' });
  });

  // --- PROTECTED GLOBAL ADMIN & STAFF CONSOLE ---
  app.get('/api/admin/refunds', requireAuth, requireConsoleAccess(), (req: AuthedRequest, res) => {
    const db = loadDb();
    const refunds = db.payments
      .filter((p) => p.refundStatus && p.refundStatus !== 'none')
      .sort((a, b) =>
        String(b.refundRequestedAt || b.createdAt).localeCompare(String(a.refundRequestedAt || a.createdAt))
      );
    res.json({ refunds });
  });

  app.post(
    '/api/admin/refunds/:id/decision',
    requireAuth,
    requireAdmin,
    async (req: AuthedRequest, res) => {
      const { decision, reversalCode } = (req.body || {}) as {
        decision?: string;
        reversalCode?: string;
      };
      if (!decision || !['approved', 'declined', 'completed'].includes(decision)) {
        res.status(400).json({ error: 'Decision must be approved, declined or completed.' });
        return;
      }
      const code = String(reversalCode || '').trim();
      if (decision === 'completed' && !code) {
        res.status(400).json({
          error: 'Record the M-Pesa reversal code before marking a refund completed.',
        });
        return;
      }

      let updated: MpesaPayment | null = null;
      await saveDb((store) => {
        const payment = store.payments.find((p) => p.id === req.params.id);
        if (!payment) return;
        payment.refundStatus = decision as MpesaPayment['refundStatus'];
        payment.refundDecidedAt = new Date().toISOString();
        if (code) payment.refundReversalCode = code;
        updated = payment;
        store.securityEvents.unshift({
          id: crypto.randomUUID(),
          type: 'refund_decision',
          actorEmail: req.user!.email,
          detail: `Refund for ${payment.planName} (${payment.mpesaCode}) marked ${decision}${
            code ? ` with reversal code ${code}` : ''
          }.`,
          createdAt: new Date().toISOString(),
        });
      });

      if (!updated) {
        res.status(404).json({ error: 'Payment not found.' });
        return;
      }
      res.json({ payment: updated });
    }
  );

  app.get('/api/admin/overview', requireAuth, requireConsoleAccess(), (req: AuthedRequest, res) => {
    const db = loadDb();
    const verifiedPayments = db.payments.filter((p) => p.status === 'verified');
    const totalRevenueKes = verifiedPayments.reduce((sum, p) => sum + p.amountKes, 0);

    const revenueByPlanMap = new Map<
      string,
      { planId: string; planName: string; paymentCount: number; revenueKes: number }
    >();
    for (const p of verifiedPayments) {
      const existing = revenueByPlanMap.get(p.planId) || {
        planId: p.planId,
        planName: p.planName,
        paymentCount: 0,
        revenueKes: 0,
      };
      existing.paymentCount += 1;
      existing.revenueKes += p.amountKes;
      revenueByPlanMap.set(p.planId, existing);
    }

    const totalGemini = runtimeMetrics.geminiSuccessCount + runtimeMetrics.geminiErrorCount;
    const availabilityPct =
      totalGemini > 0
        ? Math.round((runtimeMetrics.geminiSuccessCount / totalGemini) * 1000) / 10
        : 100;

    res.json({
      stats: {
        totalUsers: db.users.length,
        businessAccounts: db.users.filter((u) => u.accountType === 'business').length,
        activePaidSubscriptions: db.users.filter(
          (u) => u.planId !== 'free' && u.planStatus === 'active'
        ).length,
        pendingMpesaCount: db.payments.filter((p) => p.status === 'pending_verification').length,
        totalRevenueKes,
        totalAiRequests: db.usageLogs.length,
        openTicketsCount: db.tickets.filter((t) => t.status !== 'resolved').length,
      },
      systemMetrics: {
        uptimeSeconds: Math.floor((Date.now() - serverStartedAt) / 1000),
        totalHttpRequests: runtimeMetrics.totalHttpRequests,
        apiErrorCount: runtimeMetrics.apiErrorCount,
        rateLimitedCount: runtimeMetrics.rateLimitedCount,
        geminiSuccessCount: runtimeMetrics.geminiSuccessCount,
        geminiErrorCount: runtimeMetrics.geminiErrorCount,
        availabilityPct,
      },
      revenueBreakdown: Array.from(revenueByPlanMap.values()),
      effectivePermissions: getEffectivePermissions(req.user!),
      users: db.users.map(sanitizeUser),
      plans: db.plans,
      payments: db.payments,
      usageLogs: db.usageLogs.slice(0, 200),
      tickets: db.tickets,
      reports: db.reports.slice(0, 100),
      securityEvents: db.securityEvents.slice(0, 100),
      settings: db.settings,
      integrations: getIntegrationStatus(),
    });
  });

  app.patch(
    '/api/admin/reports/:id',
    requireAuth,
    requireConsoleAccess('canManageSupport'),
    async (req: AuthedRequest, res) => {
      const { id } = req.params;
      const { status, adminNotes } = req.body as {
        status?: 'open' | 'reviewed' | 'resolved';
        adminNotes?: string;
      };
      let updatedReport = null;
      await saveDb((store) => {
        const rep = store.reports.find((r) => r.id === id);
        if (!rep) return;
        if (status && ['open', 'reviewed', 'resolved'].includes(status)) rep.status = status;
        if (typeof adminNotes === 'string') rep.adminNotes = adminNotes.trim().slice(0, 800);
        rep.updatedAt = new Date().toISOString();
        updatedReport = rep;
      });
      if (!updatedReport) {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }
      res.json({ report: updatedReport });
    }
  );

  app.post('/api/admin/backup', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const info = writeBackupSnapshot();
    await saveDb((store) => {
      store.securityEvents.unshift({
        id: `sec_${crypto.randomUUID()}`,
        type: 'BACKUP_SNAPSHOT_CREATED',
        actorEmail: req.user!.email,
        detail: `Server snapshot ${info.fileName} (${info.sizeBytes} bytes) created.`,
        createdAt: info.createdAt,
      });
    });
    res.status(201).json({ backup: info });
  });

  app.get('/api/admin/backup/download', requireAuth, requireAdmin, async (req: AuthedRequest, res) => {
    const payload = createRedactedBackupPayload();
    await saveDb((store) => {
      store.securityEvents.unshift({
        id: `sec_${crypto.randomUUID()}`,
        type: 'BACKUP_DOWNLOADED',
        actorEmail: req.user!.email,
        detail: 'Administrator downloaded redacted database backup.',
        createdAt: new Date().toISOString(),
      });
    });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="genius-ai-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
  });

  app.patch(
    '/api/admin/users/:id',
    requireAuth,
    requireConsoleAccess('canManageUsers'),
    async (req: AuthedRequest, res) => {
      const { id } = req.params;
      const { planId, planStatus, role, staffPermissions } = req.body as {
        planId?: PlanId;
        planStatus?: 'active' | 'pending' | 'suspended';
        role?: 'user' | 'staff' | 'admin';
        staffPermissions?: StaffPermissions;
      };

      if ((role !== undefined || staffPermissions !== undefined) && req.user!.role !== 'admin') {
        res.status(403).json({ error: 'Only full Administrators may change roles or staff permissions.' });
        return;
      }

      let updated: StoredUser | null = null;
      await saveDb((store) => {
        const target = store.users.find((u) => u.id === id);
        if (!target) return;
        if (planId && store.plans.some((p) => p.id === planId)) target.planId = planId;
        if (planStatus && ['active', 'pending', 'suspended'].includes(planStatus)) {
          target.planStatus = planStatus;
        }
        if (role && ['user', 'staff', 'admin'].includes(role) && target.id !== req.user!.id) {
          target.role = role;
          if (role === 'staff' && !target.staffPermissions) {
            target.staffPermissions = {
              canManageUsers: false,
              canManagePlans: false,
              canVerifyPayments: true,
              canManageSupport: true,
              canManageSettings: false,
            };
          }
        }
        if (staffPermissions && typeof staffPermissions === 'object' && target.role === 'staff') {
          target.staffPermissions = {
            canManageUsers: Boolean(staffPermissions.canManageUsers),
            canManagePlans: Boolean(staffPermissions.canManagePlans),
            canVerifyPayments: Boolean(staffPermissions.canVerifyPayments),
            canManageSupport: Boolean(staffPermissions.canManageSupport),
            canManageSettings: Boolean(staffPermissions.canManageSettings),
          };
        }
        target.updatedAt = new Date().toISOString();
        updated = target;
        store.securityEvents.unshift({
          id: `sec_${crypto.randomUUID()}`,
          type: 'ADMIN_USER_UPDATED',
          actorEmail: req.user!.email,
          detail: `Updated ${target.email}: plan=${target.planId}, status=${target.planStatus}, role=${target.role}`,
          createdAt: new Date().toISOString(),
        });
      });

      if (!updated) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      res.json({ user: sanitizeUser(updated) });
    }
  );

  app.patch(
    '/api/admin/plans/:id',
    requireAuth,
    requireConsoleAccess('canManagePlans'),
    async (req: AuthedRequest, res) => {
      const { id } = req.params;
      const { name, audienceLabel, monthlyPriceKes, monthlyMessageLimit, dailyToolLimit, features, isActive } =
        req.body as {
          name?: string;
          audienceLabel?: string;
          monthlyPriceKes?: number | null;
          monthlyMessageLimit?: number;
          dailyToolLimit?: number;
          features?: string[];
          isActive?: boolean;
        };

      let updatedPlan = null;
      await saveDb((store) => {
        const plan = store.plans.find((p) => p.id === id);
        if (!plan) return;
        if (typeof name === 'string' && name.trim()) plan.name = name.trim().slice(0, 60);
        if (typeof audienceLabel === 'string' && audienceLabel.trim()) {
          plan.audienceLabel = audienceLabel.trim().slice(0, 100);
        }
        if (monthlyPriceKes === null || (typeof monthlyPriceKes === 'number' && monthlyPriceKes >= 0)) {
          plan.monthlyPriceKes = monthlyPriceKes;
        }
        if (typeof monthlyMessageLimit === 'number' && monthlyMessageLimit > 0) {
          plan.monthlyMessageLimit = Math.round(monthlyMessageLimit);
        }
        if (typeof dailyToolLimit === 'number' && dailyToolLimit > 0) {
          plan.dailyToolLimit = Math.round(dailyToolLimit);
        }
        if (Array.isArray(features)) {
          plan.features = features.map((f) => String(f).trim()).filter(Boolean).slice(0, 10);
        }
        if (typeof isActive === 'boolean') plan.isActive = isActive;
        plan.updatedAt = new Date().toISOString();
        updatedPlan = plan;
      });

      if (!updatedPlan) {
        res.status(404).json({ error: 'Subscription plan not found.' });
        return;
      }
      res.json({ plan: updatedPlan });
    }
  );

  app.post(
    '/api/admin/payments/:id/verify',
    requireAuth,
    requireConsoleAccess('canVerifyPayments'),
    async (req: AuthedRequest, res) => {
      const { id } = req.params;
      const { decision, adminNote } = req.body as {
        decision: 'verified' | 'rejected';
        adminNote?: string;
      };
      if (decision !== 'verified' && decision !== 'rejected') {
        res.status(400).json({ error: 'Decision must be verified or rejected.' });
        return;
      }

      let updatedPayment = null;
      await saveDb((store) => {
        const payment = store.payments.find((p) => p.id === id);
        if (!payment) return;
        const now = new Date().toISOString();
        payment.status = decision;
        payment.adminNote = (adminNote || '').trim().slice(0, 300);
        payment.verifiedBy = req.user!.email;
        payment.verifiedAt = now;

        if (decision === 'verified') {
          const seq = store.payments.filter((p) => p.status === 'verified').length;
          payment.receiptNumber =
            payment.receiptNumber ||
            `GAI-${new Date().getFullYear()}-${String(seq).padStart(5, '0')}`;
          const targetUser = store.users.find((u) => u.id === payment.userId);
          if (targetUser) {
            targetUser.planId = payment.planId;
            targetUser.planStatus = 'active';
            targetUser.planExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
            targetUser.updatedAt = now;
          }
        }

        store.securityEvents.unshift({
          id: `sec_${crypto.randomUUID()}`,
          type: decision === 'verified' ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
          actorEmail: req.user!.email,
          detail: `M-Pesa ${payment.mpesaCode} (${payment.planName} KSh ${payment.amountKes}) marked ${decision}.`,
          createdAt: now,
        });

        updatedPayment = payment;
      });

      if (!updatedPayment) {
        res.status(404).json({ error: 'Payment record not found.' });
        return;
      }
      res.json({ payment: updatedPayment });
    }
  );

  app.patch(
    '/api/admin/tickets/:id',
    requireAuth,
    requireConsoleAccess('canManageSupport'),
    async (req: AuthedRequest, res) => {
      const { id } = req.params;
      const { status, adminReply } = req.body as {
        status?: 'open' | 'in_progress' | 'resolved';
        adminReply?: string;
      };

      let updatedTicket = null;
      await saveDb((store) => {
        const ticket = store.tickets.find((t) => t.id === id);
        if (!ticket) return;
        if (status && ['open', 'in_progress', 'resolved'].includes(status)) {
          ticket.status = status;
        }
        if (typeof adminReply === 'string') {
          ticket.adminReply = adminReply.trim().slice(0, 2000);
        }
        ticket.updatedAt = new Date().toISOString();
        updatedTicket = ticket;
      });

      if (!updatedTicket) {
        res.status(404).json({ error: 'Ticket not found.' });
        return;
      }
      res.json({ ticket: updatedTicket });
    }
  );

  app.patch(
    '/api/admin/settings',
    requireAuth,
    requireConsoleAccess('canManageSettings'),
    async (req: AuthedRequest, res) => {
    const {
      mpesaPaybill,
      mpesaAccountName,
      mpesaTillNumber,
      supportEmail,
      announcement,
      maintenanceMode,
    } = req.body as Record<string, string | boolean>;

    let updatedSettings = null;
    await saveDb((store) => {
      if (typeof mpesaPaybill === 'string' && mpesaPaybill.trim()) {
        store.settings.mpesaPaybill = mpesaPaybill.trim().slice(0, 30);
      }
      if (typeof mpesaAccountName === 'string' && mpesaAccountName.trim()) {
        store.settings.mpesaAccountName = mpesaAccountName.trim().slice(0, 60);
      }
      if (typeof mpesaTillNumber === 'string' && mpesaTillNumber.trim()) {
        store.settings.mpesaTillNumber = mpesaTillNumber.trim().slice(0, 30);
      }
      if (typeof supportEmail === 'string' && supportEmail.trim()) {
        store.settings.supportEmail = supportEmail.trim().slice(0, 100);
      }
      if (typeof announcement === 'string') {
        store.settings.announcement = announcement.trim().slice(0, 300);
      }
      if (typeof maintenanceMode === 'boolean') {
        store.settings.maintenanceMode = maintenanceMode;
      }
      store.securityEvents.unshift({
        id: `sec_${crypto.randomUUID()}`,
        type: 'SETTINGS_UPDATED',
        actorEmail: req.user!.email,
        detail: 'Platform settings updated.',
        createdAt: new Date().toISOString(),
      });
      updatedSettings = store.settings;
    });

    res.json({ settings: updatedSettings });
  });

  // --- VITE / STATIC SERVING ---
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GENIUS AI server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start GENIUS AI server:', err);
  process.exit(1);
});
