export type WorkFormat = 'manga' | 'manhwa' | 'manhua' | 'webtoon';
export type AgeRating = 'Livre' | '+12' | '+14' | '+16' | '+18';
export type PublicationStatus = 'ongoing' | 'completed' | 'hiatus';
export type ModerationStatus = 'pending' | 'approved' | 'rejected';
export type UserRole = 'reader' | 'author' | 'moderator' | 'admin' | 'super_admin';
export type ReadingMode = 'vertical' | 'horizontal';
export type ReadingDirection = 'vertical' | 'ltr' | 'rtl';
export type ChapterContentType = 'images' | 'pdf';

// Future Monetization Architecture Types (Prepared for Phase 2 expansion)
export type MonetizationTier = 'free' | 'freemium' | 'premium';
export type SubscriptionTier = 'free' | 'plus' | 'pro';

export interface VirtualWalletSchema {
  coinBalance: number;
  subscriptionTier: SubscriptionTier;
  pendingCreatorPayoutCents: number;
  revenueShareRate: number;
}

export interface UserProfile {
  uid: string;
  username: string;
  bio?: string;
  avatarUrl?: string;
  authorBannerUrl?: string;
  socialLink?: string;
  role: UserRole;
  canDeleteChapters?: boolean;
  isProtectedSuperAdmin?: boolean;
  suspended: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivateInfo {
  uid: string;
  email: string;
  coinBalance: number;
  subscriptionTier: SubscriptionTier;
  brightness: number;
  readingDirection: ReadingDirection;
  updatedAt?: unknown;
}

export interface UserFavorite {
  workId: string;
  workTitle: string;
  workCover?: string;
  following: boolean;
  addedAt?: unknown;
}

export interface ReadingHistoryEntry {
  workId: string;
  workTitle: string;
  workCover?: string;
  chapterId: string;
  chapterNumber: number;
  chapterTitle: string;
  pageIndex: number;
  totalPages: number;
  updatedAt?: unknown;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description?: string;
  order: number;
  createdAt?: unknown;
}

export interface Work {
  id: string;
  title: string;
  authorId: string;
  authorName: string;
  synopsis: string;
  coverUrl: string;
  bannerUrl?: string;
  format: WorkFormat;
  genres: string[];
  ageRating: AgeRating;
  publicationStatus: PublicationStatus;
  moderationStatus: ModerationStatus;
  featured: boolean;
  chaptersCount: number;
  viewsCount: number;
  favoritesCount: number;
  ratingSum: number;
  ratingCount: number;
  ratingAvg: number;
  monetizationTier: MonetizationTier;
  coinPricePerChapter: number;
  createdAt?: unknown;
  updatedAt?: unknown;
  isDemo?: boolean;
}

export interface Chapter {
  id: string;
  workId: string;
  authorId: string;
  number: number;
  title: string;
  readingMode: ReadingMode;
  contentType: ChapterContentType;
  pdfUrl?: string;
  pageCount: number;
  pageUrls: string[];
  viewsCount: number;
  isLocked: boolean;
  coinCost: number;
  publishedAt?: unknown;
  updatedAt?: unknown;
  isDemo?: boolean;
}

export interface ChapterComment {
  id: string;
  workId: string;
  chapterId: string;
  userId: string;
  username: string;
  userAvatar?: string;
  content: string;
  parentCommentId: string;
  likesCount: number;
  hidden: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ReportTargetType = 'work' | 'comment' | 'user';
export type ReportReason = 'copyright' | 'inappropriate' | 'spam' | 'harassment' | 'other';
export type ReportStatus = 'open' | 'resolved' | 'dismissed';

export interface ModerationReport {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: ReportTargetType;
  targetId: string;
  workId?: string;
  reason: ReportReason;
  details: string;
  status: ReportStatus;
  resolvedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AuditAction =
  | 'chapter_deleted'
  | 'chapter_replaced'
  | 'work_created'
  | 'work_deleted'
  | 'work_moderated'
  | 'role_updated'
  | 'user_suspended'
  | 'settings_updated'
  | 'comment_removed'
  | 'report_resolved';

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail?: string;
  actorRole: string;
  action: AuditAction;
  targetType: 'chapter' | 'work' | 'user' | 'comment' | 'report' | 'settings' | 'category';
  targetId: string;
  workId?: string;
  details: string;
  createdAt?: unknown;
}

export interface PlatformSettings {
  id: string;
  siteName: string;
  maintenanceMode: boolean;
  allowRegistrations: boolean;
  maxImageSizeMb: number;
  maxPdfSizeMb: number;
  monetizationEnabled: boolean;
  creatorRevenueSharePct: number;
  adsEnabled: boolean;
  updatedBy: string;
  updatedAt?: unknown;
}
