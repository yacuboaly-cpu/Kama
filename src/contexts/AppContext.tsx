import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isOfflineFirestoreError,
  OperationType,
  testConnection,
} from '../lib/firebase';
import { DEFAULT_CATEGORIES, DEMO_WORKS } from '../data/demoWorks';
import { SupportedLocale, TRANSLATIONS, TranslationDictionary } from '../i18n/translations';
import {
  Category,
  Chapter,
  PlatformSettings,
  ReadingDirection,
  ReadingHistoryEntry,
  UserFavorite,
  UserPrivateInfo,
  UserProfile,
  Work,
} from '../types/platform';

interface AppContextValue {
  route: string;
  navigate: (to: string) => void;
  locale: SupportedLocale;
  setLocale: (loc: SupportedLocale) => void;
  t: TranslationDictionary;
  theme: 'dark' | 'light';
  toggleTheme: () => void;

  authReady: boolean;
  profileLoading: boolean;
  lastEmail: string;
  rememberEmail: (email: string) => void;
  clearLastEmail: () => void;
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  privateInfo: UserPrivateInfo | null;
  isSuperAdmin: boolean;
  isAdmin: boolean;
  isModerator: boolean;
  canDeleteChapters: boolean;
  isAuthor: boolean;

  platformSettings: PlatformSettings;
  refreshPlatformSettings: () => Promise<void>;

  works: Work[];
  firestoreWorkIds: Set<string>;
  categories: Category[];
  favorites: Record<string, UserFavorite>;
  history: Record<string, ReadingHistoryEntry>;
  loadingCatalog: boolean;

  brightness: number;
  setBrightness: (val: number) => void;
  readingDirection: ReadingDirection;
  setReadingDirection: (dir: ReadingDirection) => void;

  signInWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (username: string, email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  logout: () => Promise<void>;

  refreshCatalog: () => Promise<void>;
  refreshUserCollections: () => Promise<void>;
  refreshAuthSession: () => Promise<void>;
  toggleFavorite: (work: Work) => Promise<void>;
  saveReadingProgress: (entry: Omit<ReadingHistoryEntry, 'updatedAt'>) => void;
  becomeAuthor: () => Promise<void>;
  canUserDeleteChapter: (chapter: Chapter, work?: Work | null) => boolean;
}

const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  id: 'platform',
  siteName: 'Koma',
  maintenanceMode: false,
  allowRegistrations: true,
  maxImageSizeMb: 5,
  maxPdfSizeMb: 25,
  monetizationEnabled: false,
  creatorRevenueSharePct: 70,
  adsEnabled: false,
  updatedBy: 'system',
};

const AppContext = createContext<AppContextValue | null>(null);

const LOCAL_FAVS_KEY = 'koma_local_favorites_v1';
const LOCAL_HISTORY_KEY = 'koma_local_history_v1';
const LOCAL_PREFS_KEY = 'koma_local_prefs_v1';
const LOCAL_LAST_EMAIL_KEY = 'koma_last_email_v1';
const LOCAL_PROFILE_CACHE_KEY = 'koma_profile_cache_v1';

function readCachedProfile(uid: string): UserProfile | null {
  try {
    const map = JSON.parse(localStorage.getItem(LOCAL_PROFILE_CACHE_KEY) || '{}') as Record<
      string,
      UserProfile
    >;
    const found = map[uid];
    if (found && found.uid === uid) return found;
  } catch {
    // Ignore storage errors
  }
  return null;
}

function writeCachedProfile(profile: UserProfile): void {
  try {
    const map = JSON.parse(localStorage.getItem(LOCAL_PROFILE_CACHE_KEY) || '{}') as Record<
      string,
      UserProfile
    >;
    // Cache only non-sensitive public profile fields for instant UI hydration (never used for security rules)
    map[profile.uid] = {
      uid: profile.uid,
      username: profile.username,
      bio: profile.bio || '',
      avatarUrl: profile.avatarUrl || '',
      role: profile.role,
      suspended: Boolean(profile.suspended),
    };
    localStorage.setItem(LOCAL_PROFILE_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<string>(() => window.location.pathname || '/');
  const [locale, setLocale] = useState<SupportedLocale>('pt');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('koma_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [lastEmail, setLastEmail] = useState<string>(() => {
    try {
      return localStorage.getItem(LOCAL_LAST_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isModerator, setIsModerator] = useState(false);
  const [canDeleteChapters, setCanDeleteChapters] = useState(false);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(DEFAULT_PLATFORM_SETTINGS);

  const rememberEmail = useCallback((rawEmail: string) => {
    const clean = rawEmail.trim();
    if (!clean) return;
    setLastEmail(clean);
    try {
      localStorage.setItem(LOCAL_LAST_EMAIL_KEY, clean);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const clearLastEmail = useCallback(() => {
    setLastEmail('');
    try {
      localStorage.removeItem(LOCAL_LAST_EMAIL_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const [firestoreWorks, setFirestoreWorks] = useState<Work[]>([]);
  const [firestoreWorkIds, setFirestoreWorkIds] = useState<Set<string>>(new Set());
  const [categories, setCategories] = useState<Category[]>(DEFAULT_CATEGORIES);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [favorites, setFavorites] = useState<Record<string, UserFavorite>>(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_FAVS_KEY) || '{}');
    } catch {
      return {};
    }
  });

  const [history, setHistory] = useState<Record<string, ReadingHistoryEntry>>(() => {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_HISTORY_KEY) || '{}');
    } catch {
      return {};
    }
  });

  const [brightness, setBrightnessState] = useState<number>(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem(LOCAL_PREFS_KEY) || '{}');
      return typeof prefs.brightness === 'number' ? prefs.brightness : 100;
    } catch {
      return 100;
    }
  });

  const [readingDirection, setReadingDirectionState] = useState<ReadingDirection>(() => {
    try {
      const prefs = JSON.parse(localStorage.getItem(LOCAL_PREFS_KEY) || '{}');
      return prefs.readingDirection || 'vertical';
    } catch {
      return 'vertical';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('koma_theme', theme);
  }, [theme]);

  useEffect(() => {
    const handlePop = () => {
      setRoute(window.location.pathname || '/');
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  const navigate = useCallback((to: string) => {
    if (to === window.location.pathname + window.location.search) return;
    window.history.pushState({}, '', to);
    setRoute(to.split('?')[0] || '/');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const refreshPlatformSettings = useCallback(async () => {
    let merged = { ...DEFAULT_PLATFORM_SETTINGS };
    try {
      const res = await fetch('/api/config/upload-limits');
      if (res.ok) {
        const limits = (await res.json()) as { maxImageSizeMb?: number; maxPdfSizeMb?: number };
        if (limits.maxImageSizeMb) merged.maxImageSizeMb = limits.maxImageSizeMb;
        if (limits.maxPdfSizeMb) merged.maxPdfSizeMb = limits.maxPdfSizeMb;
      }
    } catch {
      // Ignore
    }

    try {
      const snap = await getDoc(doc(db, 'settings', 'platform'));
      if (snap.exists()) {
        merged = { ...merged, ...(snap.data() as PlatformSettings) };
      }
    } catch {
      // Ignore if not seeded yet
    }
    setPlatformSettings(merged);
  }, []);

  useEffect(() => {
    testConnection();
    refreshPlatformSettings();
  }, [refreshPlatformSettings]);

  // Verify Super Admin strictly through backend endpoint + sync Firestore profile
  const syncUserDocument = useCallback(async (user: User): Promise<boolean> => {
    // Force-refresh ID token so Firestore rules & backend always see up-to-date email_verified claim
    let token = '';
    let tokenEmailVerified = user.emailVerified;
    try {
      const tokenResult = await user.getIdTokenResult(true);
      token = tokenResult.token;
      tokenEmailVerified = Boolean(tokenResult.claims.email_verified);
    } catch {
      try {
        const fallbackResult = await user.getIdTokenResult(false);
        token = fallbackResult.token;
        tokenEmailVerified = Boolean(fallbackResult.claims.email_verified);
      } catch {
        token = '';
      }
    }

    if (user.email) {
      rememberEmail(user.email);
    }
    const cachedProfile = readCachedProfile(user.uid);

    if (!user.emailVerified || !tokenEmailVerified) {
      const fallbackName = (user.displayName || user.email?.split('@')[0] || 'Leitor').trim().slice(0, 40);
      setUserProfile(
        cachedProfile || {
          uid: user.uid,
          username: fallbackName.length >= 2 ? fallbackName : 'Leitor',
          role: 'reader',
          suspended: false,
        },
      );
      setIsSuperAdmin(false);
      setIsAdmin(false);
      setIsModerator(false);
      setCanDeleteChapters(false);
      return false;
    }

    // Ask backend to verify Firebase ID Token and identify Super Admin
    let backendSuperAdmin = false;
    if (token) {
      try {
        const res = await fetch('/api/auth/session-role', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = (await res.json()) as { isSuperAdmin?: boolean };
          backendSuperAdmin = Boolean(data.isSuperAdmin);
        }
      } catch {
        backendSuperAdmin = false;
      }
    }

    const userRef = doc(db, 'users', user.uid);
    const privRef = doc(db, 'users', user.uid, 'private', 'info');

    let profileSnap;
    try {
      profileSnap = await getDoc(userRef);
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        console.warn('Firestore temporariamente indisponível ao ler perfil; usando cache local.');
        const fallbackName = (user.displayName || user.email?.split('@')[0] || 'Leitor').trim().slice(0, 40);
        const preservedRole =
          backendSuperAdmin
            ? 'super_admin'
            : cachedProfile?.role || 'reader';
        setUserProfile(
          cachedProfile
            ? {
                ...cachedProfile,
                role: preservedRole,
              }
            : {
                uid: user.uid,
                username: fallbackName.length >= 2 ? fallbackName : 'Leitor',
                bio: '',
                avatarUrl: (user.photoURL || '').slice(0, 500),
                role: preservedRole,
                canDeleteChapters: backendSuperAdmin,
                isProtectedSuperAdmin: backendSuperAdmin,
                suspended: false,
              },
        );
        setIsSuperAdmin(backendSuperAdmin);
        setIsAdmin(backendSuperAdmin);
        setIsModerator(false);
        setCanDeleteChapters(backendSuperAdmin);
        return false;
      }
      handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
    }

    let finalProfile: UserProfile;
    if (!profileSnap.exists()) {
      const cleanUsername = (user.displayName || user.email?.split('@')[0] || 'Leitor').trim().slice(0, 40);
      const initialRole = backendSuperAdmin ? 'super_admin' : 'reader';
      const newProfile = {
        uid: user.uid,
        username: cleanUsername.length >= 2 ? cleanUsername : 'Leitor',
        bio: '',
        avatarUrl: (user.photoURL || '').slice(0, 500),
        role: initialRole,
        canDeleteChapters: backendSuperAdmin,
        isProtectedSuperAdmin: backendSuperAdmin,
        suspended: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(userRef, newProfile);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
      }
      finalProfile = {
        uid: user.uid,
        username: newProfile.username,
        bio: '',
        avatarUrl: newProfile.avatarUrl,
        role: initialRole,
        canDeleteChapters: backendSuperAdmin,
        isProtectedSuperAdmin: backendSuperAdmin,
        suspended: false,
      };
    } else {
      finalProfile = profileSnap.data() as UserProfile;
      // Automatically recognize existing studio authors if they already published works
      if (finalProfile.role === 'reader' && !backendSuperAdmin) {
        try {
          const ownWorksSnap = await getDocs(
            query(collection(db, 'works'), where('authorId', '==', user.uid), limit(1)),
          );
          if (!ownWorksSnap.empty) {
            await updateDoc(userRef, {
              role: 'author',
              updatedAt: serverTimestamp(),
            });
            finalProfile = { ...finalProfile, role: 'author' };
          }
        } catch {
          // Ignore non-fatal check
        }
      }
      // Ensure backend-verified super_admin has super_admin role & protection synced
      if (backendSuperAdmin && (finalProfile.role !== 'super_admin' || !finalProfile.isProtectedSuperAdmin)) {
        try {
          await updateDoc(userRef, {
            role: 'super_admin',
            canDeleteChapters: true,
            isProtectedSuperAdmin: true,
            suspended: false,
            updatedAt: serverTimestamp(),
          });
          finalProfile = {
            ...finalProfile,
            role: 'super_admin',
            canDeleteChapters: true,
            isProtectedSuperAdmin: true,
            suspended: false,
          };
        } catch {
          // Ignore if rules forbid
        }
      }
    }

    // Bootstrap /admins/{uid} strictly if backend confirmed super_admin
    let adminFlag = backendSuperAdmin || finalProfile.role === 'admin' || finalProfile.role === 'super_admin';
    if (backendSuperAdmin) {
      try {
        const adminRef = doc(db, 'admins', user.uid);
        const adminSnap = await getDoc(adminRef);
        if (!adminSnap.exists()) {
          await setDoc(adminRef, {
            uid: user.uid,
            email: user.email || '',
            isSuperAdmin: true,
            grantedBy: 'backend',
            createdAt: serverTimestamp(),
          });
        }
        adminFlag = true;
      } catch {
        // Ignore if already exists
      }
    } else {
      try {
        const adminSnap = await getDoc(doc(db, 'admins', user.uid));
        if (adminSnap.exists()) adminFlag = true;
      } catch {
        adminFlag = finalProfile.role === 'admin';
      }
    }

    // Check moderator explicit chapter deletion permission
    let modFlag = finalProfile.role === 'moderator';
    let modCanDelete = false;
    if (!adminFlag) {
      try {
        const modSnap = await getDoc(doc(db, 'moderators', user.uid));
        if (modSnap.exists()) {
          modFlag = true;
          modCanDelete = Boolean((modSnap.data() as { canDeleteChapters?: boolean }).canDeleteChapters);
        }
      } catch {
        // Not a moderator
      }
    }

    // Private PII & preferences doc
    try {
      const privSnap = await getDoc(privRef);
      if (!privSnap.exists()) {
        const newPriv = {
          uid: user.uid,
          email: (user.email || '').slice(0, 200),
          coinBalance: 0,
          subscriptionTier: 'free' as const,
          brightness: 100,
          readingDirection: 'vertical' as const,
          updatedAt: serverTimestamp(),
        };
        await setDoc(privRef, newPriv);
        setPrivateInfo(newPriv);
      } else {
        const pData = privSnap.data() as UserPrivateInfo;
        setPrivateInfo(pData);
        setBrightnessState(pData.brightness || 100);
        setReadingDirectionState(pData.readingDirection || 'vertical');
      }
    } catch (err) {
      if (isOfflineFirestoreError(err)) {
        console.warn('Firestore indisponível ao carregar preferências privadas; mantendo preferências locais.');
      } else {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}/private/info`);
      }
    }

    writeCachedProfile(finalProfile);
    setUserProfile(finalProfile);
    setIsSuperAdmin(backendSuperAdmin);
    setIsAdmin(adminFlag);
    setIsModerator(modFlag);
    setCanDeleteChapters(backendSuperAdmin || modCanDelete);
    return true;
  }, [rememberEmail]);

  const refreshUserCollections = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid || !auth.currentUser?.emailVerified) return;

    try {
      const favSnap = await getDocs(query(collection(db, 'users', uid, 'favorites'), limit(100)));
      const favMap: Record<string, UserFavorite> = {};
      favSnap.forEach((d) => {
        favMap[d.id] = d.data() as UserFavorite;
      });
      setFavorites((prev) => ({ ...prev, ...favMap }));
    } catch {
      // Keep local fallback
    }

    try {
      const histSnap = await getDocs(
        query(collection(db, 'users', uid, 'history'), orderBy('updatedAt', 'desc'), limit(50)),
      );
      const histMap: Record<string, ReadingHistoryEntry> = {};
      histSnap.forEach((d) => {
        histMap[d.id] = d.data() as ReadingHistoryEntry;
      });
      setHistory((prev) => ({ ...prev, ...histMap }));
    } catch {
      // Keep local fallback
    }
  }, []);

  const refreshCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const worksQ =
        isAdmin || isModerator
          ? query(collection(db, 'works'), limit(60))
          : query(collection(db, 'works'), where('moderationStatus', '==', 'approved'), limit(60));
      const snap = await getDocs(worksQ);
      const list: Work[] = [];
      const ids = new Set<string>();
      snap.forEach((d) => {
        list.push(d.data() as Work);
        ids.add(d.id);
      });

      if (auth.currentUser && !isAdmin && !isModerator) {
        try {
          const ownQ = query(
            collection(db, 'works'),
            where('authorId', '==', auth.currentUser.uid),
            limit(30),
          );
          const ownSnap = await getDocs(ownQ);
          ownSnap.forEach((d) => {
            if (!ids.has(d.id)) {
              list.push(d.data() as Work);
              ids.add(d.id);
            }
          });
        } catch {
          // Ignore
        }
      }

      setFirestoreWorks(list);
      setFirestoreWorkIds(ids);

      const catSnap = await getDocs(query(collection(db, 'categories'), orderBy('order', 'asc'), limit(30)));
      if (!catSnap.empty) {
        const cats: Category[] = [];
        catSnap.forEach((d) => cats.push(d.data() as Category));
        setCategories(cats);
      }
    } catch (err) {
      console.warn('Erro ao carregar catálogo do Firestore, mantendo catálogo inicial:', err);
    } finally {
      setLoadingCatalog(false);
    }
  }, [isAdmin, isModerator]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        if (user.email) rememberEmail(user.email);
        const cached = readCachedProfile(user.uid);
        if (cached) setUserProfile(cached);
        setProfileLoading(true);
      } else {
        setProfileLoading(false);
        setUserProfile(null);
        setPrivateInfo(null);
        setIsSuperAdmin(false);
        setIsAdmin(false);
        setIsModerator(false);
        setCanDeleteChapters(false);
      }
      try {
        if (user) {
          await syncUserDocument(user);
          await refreshUserCollections();
        }
      } catch (err) {
        console.error('Erro ao sincronizar sessão do usuário:', err);
      } finally {
        setProfileLoading(false);
        setAuthReady(true);
      }
    });
    return unsub;
  }, [syncUserDocument, refreshUserCollections, rememberEmail]);

  useEffect(() => {
    if (authReady) {
      refreshCatalog();
    }
  }, [authReady, isAdmin, isModerator, refreshCatalog]);

  const works = useMemo(() => {
    const merged = [...firestoreWorks];
    for (const demo of DEMO_WORKS) {
      if (!firestoreWorkIds.has(demo.id)) {
        merged.push(demo);
      }
    }
    return merged;
  }, [firestoreWorks, firestoreWorkIds]);

  const setBrightness = useCallback((val: number) => {
    const clamped = Math.max(40, Math.min(120, Math.round(val)));
    setBrightnessState(clamped);
    try {
      const prev = JSON.parse(localStorage.getItem(LOCAL_PREFS_KEY) || '{}');
      localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify({ ...prev, brightness: clamped }));
    } catch {
      // Ignore
    }
  }, []);

  const setReadingDirection = useCallback((dir: ReadingDirection) => {
    setReadingDirectionState(dir);
    try {
      const prev = JSON.parse(localStorage.getItem(LOCAL_PREFS_KEY) || '{}');
      localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify({ ...prev, readingDirection: dir }));
    } catch {
      // Ignore
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user.email) rememberEmail(cred.user.email);
  }, [rememberEmail]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const clean = email.trim();
      rememberEmail(clean);
      await signInWithEmailAndPassword(auth, clean, password);
    },
    [rememberEmail],
  );

  const registerWithEmail = useCallback(
    async (username: string, email: string, password: string) => {
      const clean = email.trim();
      rememberEmail(clean);
      const cred = await createUserWithEmailAndPassword(auth, clean, password);
      await updateProfile(cred.user, { displayName: username.trim().slice(0, 40) });
      await sendEmailVerification(cred.user);
    },
    [rememberEmail],
  );

  const resetPassword = useCallback(
    async (email: string) => {
      const clean = email.trim();
      rememberEmail(clean);
      await sendPasswordResetEmail(auth, clean);
    },
    [rememberEmail],
  );

  const logout = useCallback(async () => {
    await signOut(auth);
    navigate('/');
  }, [navigate]);

  const toggleFavorite = useCallback(
    async (work: Work) => {
      const currentlyFav = Boolean(favorites[work.id]?.following);
      const nextFollowing = !currentlyFav;

      const nextFavs = { ...favorites };
      if (nextFollowing) {
        nextFavs[work.id] = {
          workId: work.id,
          workTitle: work.title,
          workCover: work.coverUrl,
          following: true,
          addedAt: new Date().toISOString(),
        };
      } else {
        delete nextFavs[work.id];
      }
      setFavorites(nextFavs);
      localStorage.setItem(LOCAL_FAVS_KEY, JSON.stringify(nextFavs));

      const uid = auth.currentUser?.uid;
      if (uid && auth.currentUser?.emailVerified && firestoreWorkIds.has(work.id)) {
        const favRef = doc(db, 'users', uid, 'favorites', work.id);
        try {
          if (nextFollowing) {
            await setDoc(favRef, {
              workId: work.id,
              workTitle: work.title.slice(0, 120),
              workCover: (work.coverUrl || '').slice(0, 500),
              following: true,
              addedAt: serverTimestamp(),
            });
          } else {
            const { deleteDoc } = await import('firebase/firestore');
            await deleteDoc(favRef);
          }
          await updateDoc(doc(db, 'works', work.id), {
            favoritesCount: Math.max(0, (work.favoritesCount || 0) + (nextFollowing ? 1 : -1)),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${uid}/favorites/${work.id}`);
        }
      }
    },
    [favorites, firestoreWorkIds],
  );

  const saveReadingProgress = useCallback((entry: Omit<ReadingHistoryEntry, 'updatedAt'>) => {
    const fullEntry: ReadingHistoryEntry = {
      ...entry,
      updatedAt: new Date().toISOString(),
    };
    setHistory((prev) => {
      const next = { ...prev, [entry.workId]: fullEntry };
      localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(next));
      return next;
    });

    const uid = auth.currentUser?.uid;
    if (uid && auth.currentUser?.emailVerified) {
      const histRef = doc(db, 'users', uid, 'history', entry.workId);
      setDoc(histRef, {
        workId: entry.workId,
        workTitle: entry.workTitle.slice(0, 120),
        workCover: (entry.workCover || '').slice(0, 500),
        chapterId: entry.chapterId,
        chapterNumber: entry.chapterNumber,
        chapterTitle: entry.chapterTitle.slice(0, 120),
        pageIndex: entry.pageIndex,
        totalPages: Math.max(1, entry.totalPages),
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        console.warn('Falha ao salvar histórico na nuvem:', err);
      });
    }
  }, []);

  const refreshAuthSession = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    await user.reload();
    await user.getIdToken(true);
    setFirebaseUser(auth.currentUser);
    if (auth.currentUser) {
      await syncUserDocument(auth.currentUser);
      await refreshUserCollections();
    }
  }, [syncUserDocument, refreshUserCollections]);

  const becomeAuthor = useCallback(async () => {
    const user = auth.currentUser;
    const uid = user?.uid;
    if (!user || !uid) {
      throw new Error('Faça login com uma conta verificada para ativar o Estúdio de Autor.');
    }
    try {
      await user.reload();
      const tokenResult = await user.getIdTokenResult(true);
      if (!user.emailVerified || !tokenResult.claims.email_verified) {
        throw new Error('Confirme a verificação do seu e-mail e clique em atualizar antes de continuar.');
      }

      const userRef = doc(db, 'users', uid);
      let snap = await getDoc(userRef);
      if (!snap.exists()) {
        const synced = await syncUserDocument(user);
        if (!synced) {
          throw new Error('Não foi possível sincronizar seu perfil agora. Tente novamente.');
        }
        snap = await getDoc(userRef);
      }

      if (!snap.exists()) {
        throw new Error('Não foi possível criar seu perfil de usuário no banco de dados.');
      }

      const currentData = snap.data() as UserProfile;
      if (currentData.role === 'reader') {
        await updateDoc(userRef, {
          role: 'author',
          updatedAt: serverTimestamp(),
        });
        const updatedProfile = { ...currentData, role: 'author' as const };
        writeCachedProfile(updatedProfile);
        setUserProfile(updatedProfile);
      } else {
        writeCachedProfile(currentData);
        setUserProfile(currentData);
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('Confirme a verificação') ||
          err.message.includes('Não foi possível sincronizar') ||
          err.message.includes('Não foi possível criar'))
      ) {
        throw err;
      }
      handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
    }
  }, [syncUserDocument]);

  // Mirrors Firestore strict chapter deletion permissions (Requirement 13)
  const canUserDeleteChapter = useCallback(
    (chapter: Chapter, work?: Work | null) => {
      if (!firebaseUser || !firebaseUser.emailVerified) return false;
      if (isSuperAdmin) return true;
      if (isModerator && canDeleteChapters) return true;
      if (chapter.authorId === firebaseUser.uid && (!work || work.authorId === firebaseUser.uid)) {
        return true;
      }
      return false;
    },
    [firebaseUser, isSuperAdmin, isModerator, canDeleteChapters],
  );

  const hasOwnWorks = useMemo(
    () => Boolean(firebaseUser && firestoreWorks.some((w) => w.authorId === firebaseUser.uid)),
    [firebaseUser, firestoreWorks],
  );
  const isAuthor = isSuperAdmin || isAdmin || userProfile?.role === 'author' || hasOwnWorks;
  const t = TRANSLATIONS[locale];

  const value = useMemo<AppContextValue>(
    () => ({
      route,
      navigate,
      locale,
      setLocale,
      t,
      theme,
      toggleTheme,
      authReady,
      profileLoading,
      lastEmail,
      rememberEmail,
      clearLastEmail,
      firebaseUser,
      userProfile,
      privateInfo,
      isSuperAdmin,
      isAdmin,
      isModerator,
      canDeleteChapters,
      isAuthor,
      platformSettings,
      refreshPlatformSettings,
      works,
      firestoreWorkIds,
      categories,
      favorites,
      history,
      loadingCatalog,
      brightness,
      setBrightness,
      readingDirection,
      setReadingDirection,
      signInWithGoogle,
      loginWithEmail,
      registerWithEmail,
      resetPassword,
      logout,
      refreshCatalog,
      refreshUserCollections,
      refreshAuthSession,
      toggleFavorite,
      saveReadingProgress,
      becomeAuthor,
      canUserDeleteChapter,
    }),
    [
      route,
      navigate,
      locale,
      t,
      theme,
      toggleTheme,
      authReady,
      profileLoading,
      lastEmail,
      rememberEmail,
      clearLastEmail,
      firebaseUser,
      userProfile,
      privateInfo,
      isSuperAdmin,
      isAdmin,
      isModerator,
      canDeleteChapters,
      isAuthor,
      platformSettings,
      refreshPlatformSettings,
      works,
      firestoreWorkIds,
      categories,
      favorites,
      history,
      loadingCatalog,
      brightness,
      setBrightness,
      readingDirection,
      setReadingDirection,
      signInWithGoogle,
      loginWithEmail,
      registerWithEmail,
      resetPassword,
      logout,
      refreshCatalog,
      refreshUserCollections,
      refreshAuthSession,
      toggleFavorite,
      saveReadingProgress,
      becomeAuthor,
      canUserDeleteChapter,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
