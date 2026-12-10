export type UserRole = 'user' | 'staff' | 'admin';

export interface StaffPermissions {
  canManageUsers: boolean;
  canManagePlans: boolean;
  canVerifyPayments: boolean;
  canManageSupport: boolean;
  canManageSettings: boolean;
}

export type PlanId = 'free' | 'starter' | 'plus' | 'pro' | 'business' | 'enterprise';

export type AccountType = 'individual' | 'student' | 'professional' | 'creator' | 'business';

export type ChatMode =
  | 'general'
  | 'research'
  | 'writing'
  | 'coding'
  | 'education'
  | 'translation'
  | 'business'
  | 'creative';

export type ModelChoice = 'auto' | 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite';

export type ThemeMode = 'light' | 'dark';

export type VoicePersona = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export type PreferredCurrency = 'KES' | 'USD' | 'EUR' | 'GBP';

export type FontScale = 'small' | 'medium' | 'large';

export interface PersonalizationConfig {
  preferredModel: ModelChoice;
  responseStyle: 'balanced' | 'concise' | 'detailed';
  expertiseLevel: 'adaptive' | 'beginner' | 'expert';
  customInstructions: string;
  memoryEnabled?: boolean;
  fontSize?: FontScale;
  reducedMotion?: boolean;
  highContrast?: boolean;
  preferredCurrency?: PreferredCurrency;
  timeZone?: string;
  aiTrainingOptOut?: boolean;
  analyticsConsent?: boolean;
}

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  audienceLabel: string;
  monthlyPriceKes: number | null; // null = Custom Enterprise Pricing
  monthlyMessageLimit: number;
  dailyToolLimit: number;
  maxAttachmentMb: number;
  features: string[];
  isActive: boolean;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  category: 'payment' | 'subscription' | 'security' | 'task' | 'usage' | 'system';
  title: string;
  body: string;
  href: string | null;
  read: boolean;
  createdAt: string;
}

export interface NotificationPreferences {
  payment: boolean;
  subscription: boolean;
  security: boolean;
  task: boolean;
  usage: boolean;
  system: boolean;
}

export interface UserProfile {
  /** ISO timestamp of the last time the user marked the notification feed as read. */
  notificationReadAt?: string;
  notificationPreferences?: Partial<NotificationPreferences>;
  id: string;
  fullName: string;
  email: string;
  countryCode: string;
  phoneNumber: string;
  /** Separate from the login phone: the number M-Pesa is charged on. */
  paymentPhoneNumber?: string;
  accountType: AccountType;
  companyName: string;
  bio: string;
  avatarUrl?: string;
  preferredLanguage: string;
  role: UserRole;
  staffPermissions?: StaffPermissions;
  planId: PlanId;
  planStatus: 'active' | 'pending' | 'suspended';
  planExpiresAt: string | null;
  personalization?: PersonalizationConfig;
  createdAt: string;
  updatedAt: string;
}

export interface AttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'document' | 'audio';
}

export interface PendingAttachment extends AttachmentMeta {
  base64Data: string;
  previewUrl?: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: ChatMode;
  attachments?: AttachmentMeta[];
  sources?: GroundingSource[];
  saved?: boolean;
  feedback?: 'up' | 'down' | null;
  modelUsed?: string;
  finishReason?: string;
  incompleteReason?: 'truncated' | 'interrupted' | 'network' | null;
  createdAt: string;
}

export interface Conversation {
  id: string;
  userId: string;
  title: string;
  mode: ChatMode;
  isSaved: boolean;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface UploadedFileRecord {
  id: string;
  userId: string;
  conversationId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'document' | 'audio';
  createdAt: string;
}

export interface MpesaPayment {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  planId: PlanId;
  planName: string;
  amountKes: number;
  phoneNumber: string;
  mpesaCode: string;
  method: 'manual_code' | 'daraja_stk';
  checkoutRequestId?: string;
  status: 'pending_verification' | 'verified' | 'rejected';
  receiptNumber: string | null;
  adminNote: string;
  verifiedBy: string | null;
  createdAt: string;
  verifiedAt: string | null;
  refundStatus?: 'none' | 'requested' | 'approved' | 'declined' | 'completed';
  refundReversalCode?: string;
  refundDecidedAt?: string;
  refundReason?: string;
  refundRequestedAt?: string;
}

export interface SupportTicket {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  subject: string;
  category: 'billing' | 'technical' | 'enterprise' | 'general';
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  adminReply: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiUsageLog {
  id: string;
  userId: string;
  userEmail: string;
  feature: string;
  model: string;
  status: 'success' | 'error';
  createdAt: string;
}

export interface SecurityAuditEvent {
  id: string;
  type: string;
  actorEmail: string;
  detail: string;
  createdAt: string;
}

export interface PlatformSettings {
  mpesaPaybill: string;
  mpesaAccountName: string;
  mpesaTillNumber: string;
  supportEmail: string;
  announcement: string;
  maintenanceMode: boolean;
  adminClaimed: boolean;
}

export interface IntegrationStatus {
  geminiConfigured: boolean;
  googleOAuthConfigured: boolean;
  mpesaDarajaConfigured: boolean;
  stripeConfigured: boolean;
  smtpConfigured: boolean;
  adminPasscodeEnvConfigured: boolean;
  adminClaimed: boolean;
}

export type ToolId =
  | 'image_generator'
  | 'writing_studio'
  | 'research_assistant'
  | 'coding_assistant'
  | 'website_builder'
  | 'business_planner'
  | 'pdf_assistant'
  | 'video_assistant'
  | 'voice_assistant'
  | 'translator'
  | 'learning_assistant'
  | 'cv_builder'
  | 'presentation_creator'
  | 'social_media_creator'
  | 'data_analysis'
  | 'productivity_assistant';

export interface WorkspaceNote {
  id: string;
  userId: string;
  projectId?: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceTask {
  id: string;
  title: string;
  done: boolean;
}

export interface WorkspaceProject {
  id: string;
  userId: string;
  name: string;
  description: string;
  tasks: WorkspaceTask[];
  createdAt: string;
  updatedAt: string;
}

export interface LearningQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface LearningTopicProgress {
  id: string;
  userId: string;
  topic: string;
  level: string;
  quizzesTaken: number;
  correctAnswers: number;
  totalQuestions: number;
  lastScorePct: number;
  updatedAt: string;
}

export interface DeveloperApiKey {
  id: string;
  userId: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  createdAt: string;
}

export interface TeamWorkspaceMember {
  email: string;
  role: 'owner' | 'editor' | 'viewer';
  joinedAt: string;
}

export interface TeamWorkspace {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  members: TeamWorkspaceMember[];
  createdAt: string;
  updatedAt: string;
}

export interface ContentReport {
  id: string;
  userId: string;
  userEmail: string;
  conversationId: string;
  messageId: string;
  reason: 'inaccurate' | 'harmful' | 'privacy' | 'bias' | 'other';
  details: string;
  excerpt: string;
  status: 'open' | 'reviewed' | 'resolved';
  adminNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SystemMetrics {
  uptimeSeconds: number;
  totalHttpRequests: number;
  apiErrorCount: number;
  rateLimitedCount: number;
  geminiSuccessCount: number;
  geminiErrorCount: number;
  availabilityPct: number;
}

