import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  FileText,
  Flag,
  FolderPlus,
  Lock,
  Settings,
  ShieldAlert,
  Star,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useApp } from '../contexts/AppContext';
import { DEFAULT_CATEGORIES, DEMO_WORKS, getDemoChaptersForWork } from '../data/demoWorks';
import { auth, db, handleFirestoreError, OperationType, recordAuditLog } from '../lib/firebase';
import { deleteUploadedAssets, generateSafeId, LIMITS, sanitizeText, slugify } from '../lib/validation';
import {
  AuditLog,
  Chapter,
  ModerationReport,
  PlatformSettings,
  UserProfile,
  UserRole,
} from '../types/platform';

export function AdminPage() {
  const {
    isAdmin,
    isSuperAdmin,
    firebaseUser,
    userProfile,
    works,
    firestoreWorkIds,
    categories,
    platformSettings,
    refreshPlatformSettings,
    refreshCatalog,
    navigate,
  } = useApp();

  const [tab, setTab] = useState<'works' | 'users' | 'categories' | 'reports' | 'settings' | 'logs'>('works');
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [reportsList, setReportsList] = useState<ModerationReport[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [expandedWorkId, setExpandedWorkId] = useState<string | null>(null);
  const [workChapters, setWorkChapters] = useState<Chapter[]>([]);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryDesc, setNewCategoryDesc] = useState('');
  const [settingsForm, setSettingsForm] = useState<PlatformSettings>(platformSettings);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    setSettingsForm(platformSettings);
  }, [platformSettings]);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const uSnap = await getDocs(query(collection(db, 'users'), limit(120)));
      const uArr: UserProfile[] = [];
      uSnap.forEach((d) => uArr.push(d.data() as UserProfile));
      setUsersList(uArr);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }

    try {
      const rSnap = await getDocs(
        query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(100)),
      );
      const rArr: ModerationReport[] = [];
      rSnap.forEach((d) => rArr.push(d.data() as ModerationReport));
      setReportsList(rArr);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'reports');
    }

    try {
      const lSnap = await getDocs(
        query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(100)),
      );
      const lArr: AuditLog[] = [];
      lSnap.forEach((d) => lArr.push(d.data() as AuditLog));
      setAuditLogs(lArr);
    } catch {
      setAuditLogs([]);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) loadAdminData();
  }, [isAdmin, loadAdminData]);

  if (!firebaseUser || !isAdmin) {
    return (
      <main className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
          Acesso Restrito
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Esta área é protegida e exclusiva para a administração da plataforma.
        </p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-semibold"
        >
          Voltar ao início
        </button>
      </main>
    );
  }

  const toggleExpandWorkChapters = async (workId: string) => {
    if (expandedWorkId === workId) {
      setExpandedWorkId(null);
      setWorkChapters([]);
      return;
    }
    setExpandedWorkId(workId);
    if (!firestoreWorkIds.has(workId)) {
      setWorkChapters([]);
      return;
    }
    try {
      const snap = await getDocs(
        query(collection(db, 'works', workId, 'chapters'), orderBy('number', 'asc'), limit(200)),
      );
      const list: Chapter[] = [];
      snap.forEach((d) => list.push(d.data() as Chapter));
      setWorkChapters(list);
    } catch {
      setWorkChapters([]);
    }
  };

  const handleSeedDemoCatalog = async () => {
    if (!firebaseUser) return;
    setSeeding(true);
    setFeedback('');
    setErrorMsg('');
    try {
      for (const cat of DEFAULT_CATEGORIES) {
        await setDoc(doc(db, 'categories', cat.id), {
          id: cat.id,
          name: cat.name,
          slug: cat.slug,
          description: cat.description || '',
          order: cat.order,
          createdAt: serverTimestamp(),
        });
      }

      for (const w of DEMO_WORKS) {
        if (!firestoreWorkIds.has(w.id)) {
          await setDoc(doc(db, 'works', w.id), {
            id: w.id,
            title: w.title,
            authorId: firebaseUser.uid,
            authorName: w.authorName,
            synopsis: w.synopsis,
            coverUrl: w.coverUrl || '/src/assets/images/cover_atelier_cinzas_1797483040116.jpg',
            bannerUrl: w.bannerUrl || '',
            format: w.format,
            genres: w.genres,
            ageRating: w.ageRating,
            publicationStatus: w.publicationStatus,
            moderationStatus: 'approved',
            featured: w.featured,
            chaptersCount: w.chaptersCount,
            viewsCount: 0,
            favoritesCount: 0,
            ratingSum: 0,
            ratingCount: 0,
            ratingAvg: 0,
            monetizationTier: w.monetizationTier,
            coinPricePerChapter: w.coinPricePerChapter,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          const chs = getDemoChaptersForWork(w);
          for (const ch of chs) {
            await setDoc(doc(db, 'works', w.id, 'chapters', ch.id), {
              id: ch.id,
              workId: w.id,
              authorId: firebaseUser.uid,
              number: ch.number,
              title: ch.title,
              readingMode: ch.readingMode,
              contentType: 'images',
              pageCount: ch.pageUrls.length,
              pageUrls: ch.pageUrls,
              viewsCount: 0,
              isLocked: false,
              coinCost: 0,
              publishedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
      await refreshCatalog();
      setFeedback('Catálogo inicial e categorias sincronizados no Firestore!');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'works');
    } finally {
      setSeeding(false);
    }
  };

  const handleWorkModeration = async (workId: string, status: 'approved' | 'rejected') => {
    if (!firestoreWorkIds.has(workId)) {
      setFeedback('Sincronize a obra no Firestore antes de moderar.');
      return;
    }
    try {
      await updateDoc(doc(db, 'works', workId), {
        moderationStatus: status,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        actorRole: userProfile?.role || 'admin',
        action: 'work_moderated',
        targetType: 'work',
        targetId: workId,
        workId,
        details: `Obra alterada para "${status}".`,
      });
      await refreshCatalog();
      await loadAdminData();
      setFeedback(`Obra ${status === 'approved' ? 'aprovada' : 'rejeitada'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `works/${workId}`);
    }
  };

  const handleToggleFeatured = async (workId: string, currentFeatured: boolean) => {
    if (!firestoreWorkIds.has(workId)) {
      setFeedback('Inicialize o catálogo no Firestore para destacar obras demo.');
      return;
    }
    try {
      await updateDoc(doc(db, 'works', workId), {
        featured: !currentFeatured,
        updatedAt: serverTimestamp(),
      });
      await refreshCatalog();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `works/${workId}`);
    }
  };

  const handleDeleteWork = async (workId: string, workTitle: string) => {
    if (!firestoreWorkIds.has(workId)) return;
    try {
      await deleteDoc(doc(db, 'works', workId));
      await recordAuditLog({
        actorRole: userProfile?.role || 'admin',
        action: 'work_deleted',
        targetType: 'work',
        targetId: workId,
        workId,
        details: `Obra excluída: "${workTitle}".`,
      });
      await refreshCatalog();
      await loadAdminData();
      setFeedback('Obra removida e registrada no histórico.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `works/${workId}`);
    }
  };

  const handleDeleteChapterAsAdmin = async (ch: Chapter) => {
    if (!isSuperAdmin) {
      setErrorMsg('Apenas o administrador principal pode excluir capítulos de qualquer autor.');
      return;
    }
    const parentWork = works.find((w) => w.id === ch.workId);
    try {
      await deleteDoc(doc(db, 'works', ch.workId, 'chapters', ch.id));
      if (parentWork) {
        await updateDoc(doc(db, 'works', ch.workId), {
          chaptersCount: Math.max(0, (parentWork.chaptersCount || 1) - 1),
          updatedAt: serverTimestamp(),
        });
      }
      await deleteUploadedAssets([...(ch.pageUrls || []), ...(ch.pdfUrl ? [ch.pdfUrl] : [])]);
      await recordAuditLog({
        actorRole: 'super_admin',
        action: 'chapter_deleted',
        targetType: 'chapter',
        targetId: ch.id,
        workId: ch.workId,
        details: `Super Admin excluiu Cap. ${ch.number} ("${ch.title}") da obra "${parentWork?.title || ch.workId}".`,
      });
      setWorkChapters((prev) => prev.filter((item) => item.id !== ch.id));
      await refreshCatalog();
      await loadAdminData();
      setFeedback(`Capítulo ${ch.number} excluído com registro de auditoria.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `works/${ch.workId}/chapters/${ch.id}`);
    }
  };

  const handleUpdateUserRole = async (u: UserProfile, role: UserRole) => {
    if (u.isProtectedSuperAdmin || u.role === 'super_admin') {
      setErrorMsg('A conta principal de Super Administrador não pode ser alterada ou rebaixada.');
      return;
    }
    if (role === 'admin' && !isSuperAdmin) {
      setErrorMsg('Apenas o administrador principal pode promover usuários a administrador.');
      return;
    }
    setErrorMsg('');
    try {
      await updateDoc(doc(db, 'users', u.uid), {
        role,
        canDeleteChapters: role === 'admin' || role === 'super_admin' ? true : Boolean(u.canDeleteChapters),
        updatedAt: serverTimestamp(),
      });

      if (role === 'admin') {
        await setDoc(doc(db, 'admins', u.uid), {
          uid: u.uid,
          email: 'delegated@koma.ink',
          isSuperAdmin: false,
          grantedBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
      } else if (isSuperAdmin) {
        try {
          await deleteDoc(doc(db, 'admins', u.uid));
        } catch {
          // Not in admins
        }
      }

      if (role === 'moderator' && isSuperAdmin) {
        await setDoc(doc(db, 'moderators', u.uid), {
          uid: u.uid,
          canDeleteChapters: Boolean(u.canDeleteChapters),
          grantedBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (isSuperAdmin) {
        try {
          await deleteDoc(doc(db, 'moderators', u.uid));
        } catch {
          // Not in moderators
        }
      }

      await recordAuditLog({
        actorRole: userProfile?.role || 'admin',
        action: 'role_updated',
        targetType: 'user',
        targetId: u.uid,
        details: `Função de "${u.username}" alterada para "${role}".`,
      });
      await loadAdminData();
      setFeedback(`Permissão de ${u.username} atualizada para ${role}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${u.uid}`);
    }
  };

  const handleToggleModeratorChapterDelete = async (u: UserProfile) => {
    if (!isSuperAdmin) {
      setErrorMsg('Apenas o administrador principal pode autorizar moderadores a excluir capítulos.');
      return;
    }
    const nextAllow = !u.canDeleteChapters;
    try {
      await updateDoc(doc(db, 'users', u.uid), {
        canDeleteChapters: nextAllow,
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'moderators', u.uid), {
        uid: u.uid,
        canDeleteChapters: nextAllow,
        grantedBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        actorRole: 'super_admin',
        action: 'role_updated',
        targetType: 'user',
        targetId: u.uid,
        details: `Moderador "${u.username}": permissão de excluir capítulos = ${nextAllow ? 'CONCEDIDA' : 'REVOGADA'}.`,
      });
      await loadAdminData();
      setFeedback('Permissão de exclusão do moderador atualizada.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `moderators/${u.uid}`);
    }
  };

  const handleToggleSuspendUser = async (u: UserProfile) => {
    if (u.isProtectedSuperAdmin || u.role === 'super_admin') {
      setErrorMsg('A conta principal não pode ser suspensa.');
      return;
    }
    try {
      await updateDoc(doc(db, 'users', u.uid), {
        suspended: !u.suspended,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        actorRole: userProfile?.role || 'admin',
        action: 'user_suspended',
        targetType: 'user',
        targetId: u.uid,
        details: `Usuário "${u.username}" ${!u.suspended ? 'suspenso' : 'reativado'}.`,
      });
      await loadAdminData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${u.uid}`);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = sanitizeText(newCategoryName, LIMITS.categoryNameMax);
    const slug = slugify(cleanName);
    if (!cleanName || !slug) return;
    const catId = generateSafeId('cat');
    try {
      await setDoc(doc(db, 'categories', catId), {
        id: catId,
        name: cleanName,
        slug,
        description: sanitizeText(newCategoryDesc, 200),
        order: categories.length + 1,
        createdAt: serverTimestamp(),
      });
      setNewCategoryName('');
      setNewCategoryDesc('');
      await refreshCatalog();
      setFeedback('Categoria adicionada.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `categories/${catId}`);
    }
  };

  const handleDeleteCategory = async (catId: string) => {
    try {
      await deleteDoc(doc(db, 'categories', catId));
      await refreshCatalog();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `categories/${catId}`);
    }
  };

  const handleResolveReport = async (rep: ModerationReport, status: 'resolved' | 'dismissed') => {
    try {
      await updateDoc(doc(db, 'reports', rep.id), {
        status,
        resolvedBy: firebaseUser.uid,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        actorRole: userProfile?.role || 'admin',
        action: 'report_resolved',
        targetType: 'report',
        targetId: rep.id,
        details: `Denúncia ${rep.id} marcada como "${status}".`,
      });
      await loadAdminData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reports/${rep.id}`);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) {
      setErrorMsg('Somente o administrador principal pode alterar as configurações gerais.');
      return;
    }
    setErrorMsg('');
    setFeedback('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const apiRes = await fetch('/api/admin/upload-limits', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          maxImageSizeMb: settingsForm.maxImageSizeMb,
          maxPdfSizeMb: settingsForm.maxPdfSizeMb,
        }),
      });
      if (!apiRes.ok) {
        const body = (await apiRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'Erro ao atualizar limites no servidor.');
      }

      await setDoc(doc(db, 'settings', 'platform'), {
        id: 'platform',
        siteName: sanitizeText(settingsForm.siteName || 'Koma', 60),
        maintenanceMode: Boolean(settingsForm.maintenanceMode),
        allowRegistrations: Boolean(settingsForm.allowRegistrations),
        maxImageSizeMb: Math.max(1, Math.min(20, Number(settingsForm.maxImageSizeMb) || 5)),
        maxPdfSizeMb: Math.max(1, Math.min(100, Number(settingsForm.maxPdfSizeMb) || 25)),
        monetizationEnabled: Boolean(settingsForm.monetizationEnabled),
        creatorRevenueSharePct: Math.max(10, Math.min(95, Number(settingsForm.creatorRevenueSharePct) || 70)),
        adsEnabled: Boolean(settingsForm.adsEnabled),
        updatedBy: firebaseUser.uid,
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        actorRole: 'super_admin',
        action: 'settings_updated',
        targetType: 'settings',
        targetId: 'platform',
        details: `Configurações atualizadas (PDF máx: ${settingsForm.maxPdfSizeMb} MB, Img máx: ${settingsForm.maxImageSizeMb} MB, Repasse: ${settingsForm.creatorRevenueSharePct}%).`,
      });
      await refreshPlatformSettings();
      await loadAdminData();
      setFeedback('Configurações gerais e limites de upload atualizados com sucesso!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    }
  };

  const pendingWorks = works.filter((w) => w.moderationStatus === 'pending');
  const openReports = reportsList.filter((r) => r.status === 'open');
  const totalReads = works.reduce((acc, w) => acc + (w.viewsCount || 0), 0);

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-zinc-900 dark:text-white">
              Administração
            </h1>
            {isSuperAdmin && (
              <span className="text-xs font-medium text-rose-500">
                · Administrador Principal
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Controle total de obras, capítulos, usuários, permissões, configurações, auditoria e monetização.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigate('/autores')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold min-h-[40px]"
          >
            <FileText className="w-4 h-4" />
            <span>Estúdio (Criar Obra/Cap.)</span>
          </button>
          <button
            type="button"
            onClick={handleSeedDemoCatalog}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-100 dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 hover:border-rose-500/40 text-xs font-semibold min-h-[40px]"
          >
            <Database className="w-4 h-4 text-rose-500" />
            <span>{seeding ? 'Sincronizando...' : 'Sincronizar Catálogo Demo'}</span>
          </button>
        </div>
      </div>

      {/* Complete Platform Statistics */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Obras no catálogo', value: works.length },
          { label: 'Aguardando aprovação', value: pendingWorks.length },
          { label: 'Usuários registrados', value: usersList.length },
          { label: 'Leituras totais', value: totalReads.toLocaleString('pt-BR') },
          { label: 'Denúncias em aberto', value: openReports.length },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="p-4 rounded-xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 space-y-1"
          >
            <div className="text-xs text-zinc-500 dark:text-zinc-400">{kpi.label}</div>
            <div className="font-display text-2xl font-bold tabular-nums text-zinc-900 dark:text-white">
              {kpi.value}
            </div>
          </div>
        ))}
      </section>

      {feedback && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
          {errorMsg}
        </div>
      )}

      {/* Admin Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 dark:border-white/8 pb-3">
        {[
          { id: 'works', label: `Obras & Capítulos (${works.length})`, icon: Star },
          { id: 'users', label: `Usuários & Permissões (${usersList.length})`, icon: Users },
          { id: 'categories', label: `Categorias (${categories.length})`, icon: FolderPlus },
          { id: 'reports', label: `Denúncias (${openReports.length})`, icon: Flag },
          { id: 'settings', label: 'Configurações & Monetização', icon: Settings },
          { id: 'logs', label: `Histórico (${auditLogs.length})`, icon: Activity },
        ].map((tItem) => {
          const Icon = tItem.icon;
          return (
            <button
              key={tItem.id}
              type="button"
              onClick={() => setTab(tItem.id as typeof tab)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium min-h-[38px] ${
                tab === tItem.id
                  ? 'bg-rose-600 text-white'
                  : 'text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/5'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tItem.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Works & Chapters Moderation */}
      {tab === 'works' && (
        <section className="space-y-3">
          {works.map((w) => {
            const inDb = firestoreWorkIds.has(w.id);
            const isExpanded = expandedWorkId === w.id;
            return (
              <div
                key={w.id}
                className="rounded-xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 overflow-hidden"
              >
                <div className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => navigate(`/obra/${w.id}`)}
                        className="font-display text-sm font-bold text-zinc-900 dark:text-white hover:text-rose-500 truncate"
                      >
                        {w.title}
                      </button>
                      <span className="text-xs text-zinc-500">
                        {inDb ? '· Firestore' : '· Demo local'}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-500 flex flex-wrap gap-2">
                      <span>Autor: {w.authorName}</span>
                      <span>·</span>
                      <span>{w.chaptersCount} capítulos</span>
                      <span>·</span>
                      <span>Status: {w.moderationStatus}</span>
                      <span>·</span>
                      <span>Destaque: {w.featured ? 'Sim' : 'Não'}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {inDb && (
                      <>
                        <button
                          type="button"
                          onClick={() => toggleExpandWorkChapters(w.id)}
                          className="px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-white/5 hover:bg-zinc-200 dark:hover:bg-white/10 text-xs font-medium"
                        >
                          {isExpanded ? 'Ocultar capítulos' : 'Ver capítulos'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleWorkModeration(w.id, 'approved')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25 text-xs font-medium"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Aprovar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleWorkModeration(w.id, 'rejected')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-400 hover:bg-amber-500/25 text-xs font-medium"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Rejeitar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleFeatured(w.id, w.featured)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium ${
                            w.featured
                              ? 'bg-rose-600 text-white'
                              : 'bg-zinc-100 dark:bg-white/5 text-zinc-400'
                          }`}
                        >
                          <Star className="w-3.5 h-3.5" />
                          <span>{w.featured ? 'Destacada' : 'Destacar'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteWork(w.id, w.title)}
                          className="p-2 rounded-lg text-zinc-400 hover:text-rose-500"
                          aria-label="Remover obra"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="border-t border-white/8 bg-[#0B0C10]/60 px-4 py-3 space-y-2">
                    {workChapters.length === 0 ? (
                      <p className="text-xs text-zinc-500">Nenhum capítulo encontrado nesta obra.</p>
                    ) : (
                      workChapters.map((ch) => (
                        <div
                          key={ch.id}
                          className="flex items-center justify-between gap-3 py-1.5 text-xs"
                        >
                          <span className="text-zinc-300 truncate">
                            Cap. {ch.number} — {ch.title} ({ch.contentType === 'pdf' ? 'PDF' : 'Imagens'} ·{' '}
                            {ch.pageCount || ch.pageUrls?.length || 1} págs)
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => navigate(`/ler/${ch.workId}/${ch.id}`)}
                              className="text-zinc-400 hover:text-white"
                            >
                              Ler
                            </button>
                            {isSuperAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeleteChapterAsAdmin(ch)}
                                className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300 font-medium"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Excluir capítulo</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* Tab 2: Users, Authors, Moderators & Super Admin Protection */}
      {tab === 'users' && (
        <section className="space-y-3">
          {usersList.map((u) => {
            const protectedAccount = Boolean(u.isProtectedSuperAdmin || u.role === 'super_admin');
            return (
              <div
                key={u.uid}
                className="p-4 rounded-xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-display text-sm font-bold text-zinc-900 dark:text-white">
                      {u.username}
                    </span>
                    {protectedAccount && (
                      <span className="inline-flex items-center gap-1 text-xs text-rose-500 font-medium">
                        <Lock className="w-3 h-3" />
                        Super Administrador
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-zinc-500">
                    Função: {u.role} · Estado: {u.suspended ? 'Suspenso' : 'Ativo'}
                    {u.role === 'moderator' && (
                      <>
                        {' · '}
                        Excluir capítulos: {u.canDeleteChapters ? 'Autorizado' : 'Bloqueado'}
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {protectedAccount ? (
                    <span className="text-xs text-zinc-500 italic">Conta principal protegida</span>
                  ) : (
                    <>
                      <select
                        value={u.role}
                        onChange={(e) => handleUpdateUserRole(u, e.target.value as UserRole)}
                        className="px-3 py-1.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-xs"
                      >
                        <option value="reader">Leitor</option>
                        <option value="author">Autor</option>
                        <option value="moderator">Moderador</option>
                        {isSuperAdmin && <option value="admin">Administrador</option>}
                      </select>

                      {u.role === 'moderator' && isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => handleToggleModeratorChapterDelete(u)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                            u.canDeleteChapters
                              ? 'bg-amber-500/20 text-amber-400'
                              : 'bg-zinc-100 dark:bg-white/5 text-zinc-400'
                          }`}
                        >
                          {u.canDeleteChapters ? 'Revogar exclusão cap.' : 'Autorizar exclusão cap.'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleToggleSuspendUser(u)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                          u.suspended
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {u.suspended ? 'Reativar' : 'Suspender'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Tab 3: Categories */}
      {tab === 'categories' && (
        <section className="space-y-6 max-w-2xl">
          <form
            onSubmit={handleAddCategory}
            className="p-4 rounded-xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 flex flex-col sm:flex-row gap-3"
          >
            <input
              type="text"
              required
              maxLength={LIMITS.categoryNameMax}
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="Nome da categoria (ex: Terror)"
              className="flex-1 px-3.5 py-2 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
            />
            <input
              type="text"
              maxLength={200}
              value={newCategoryDesc}
              onChange={(e) => setNewCategoryDesc(e.target.value)}
              placeholder="Descrição breve (opcional)"
              className="flex-1 px-3.5 py-2 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
            >
              Adicionar
            </button>
          </form>

          <div className="divide-y divide-zinc-200 dark:divide-white/8 rounded-xl border border-zinc-200 dark:border-white/8 bg-white dark:bg-[#13151C]">
            {categories.map((cat) => (
              <div key={cat.id} className="px-4 py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-zinc-900 dark:text-white">{cat.name}</div>
                  {cat.description && <div className="text-xs text-zinc-500">{cat.description}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteCategory(cat.id)}
                  className="p-2 text-zinc-400 hover:text-rose-500"
                  aria-label="Excluir categoria"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tab 4: Reports */}
      {tab === 'reports' && (
        <section className="space-y-3">
          {reportsList.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-500 border border-dashed border-white/10 rounded-xl">
              Nenhuma denúncia registrada até o momento.
            </div>
          ) : (
            reportsList.map((rep) => (
              <div
                key={rep.id}
                className="p-4 rounded-xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-zinc-900 dark:text-white">
                    Alvo: {rep.targetType} ({rep.targetId}) · Motivo: {rep.reason}
                  </div>
                  <p className="text-xs text-zinc-400">{rep.details}</p>
                  <div className="text-xs text-zinc-500">
                    Por: {rep.reporterName} · Status: {rep.status}
                  </div>
                </div>
                {rep.status === 'open' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleResolveReport(rep, 'resolved')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 text-xs font-medium"
                    >
                      Resolver
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResolveReport(rep, 'dismissed')}
                      className="px-3 py-1.5 rounded-lg bg-zinc-500/15 text-zinc-400 text-xs font-medium"
                    >
                      Descartar
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      )}

      {/* Tab 5: General Settings, Upload Limits & Monetization (Super Admin) */}
      {tab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-2xl p-6 rounded-2xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 space-y-5"
        >
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
              Configurações Gerais, Limites e Monetização
            </h2>
            <p className="text-xs text-zinc-500">
              {isSuperAdmin
                ? 'Alterações são aplicadas no servidor e no Firestore em tempo real.'
                : 'Somente o Administrador Principal pode alterar estas configurações.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <label className="text-xs font-medium text-zinc-500">Nome da plataforma</label>
              <input
                type="text"
                disabled={!isSuperAdmin}
                maxLength={60}
                value={settingsForm.siteName}
                onChange={(e) => setSettingsForm({ ...settingsForm, siteName: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-500">
                Limite por imagem (1–20 MB)
              </label>
              <input
                type="number"
                min={1}
                max={20}
                disabled={!isSuperAdmin}
                value={settingsForm.maxImageSizeMb}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, maxImageSizeMb: Number(e.target.value) })
                }
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-500">
                Limite por PDF de capítulo (1–100 MB)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                disabled={!isSuperAdmin}
                value={settingsForm.maxPdfSizeMb}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, maxPdfSizeMb: Number(e.target.value) })
                }
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm disabled:opacity-60"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-500">
                Repasse aos autores (10–95%)
              </label>
              <input
                type="number"
                min={10}
                max={95}
                disabled={!isSuperAdmin}
                value={settingsForm.creatorRevenueSharePct}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    creatorRevenueSharePct: Number(e.target.value),
                  })
                }
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm disabled:opacity-60"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-2">
            {[
              { key: 'allowRegistrations', label: 'Permitir novos cadastros de usuários' },
              { key: 'maintenanceMode', label: 'Modo manutenção da plataforma' },
              { key: 'monetizationEnabled', label: 'Preparar módulos de moedas e assinaturas (Fase 2)' },
              { key: 'adsEnabled', label: 'Habilitar espaços publicitários (Fase 2)' },
            ].map((toggle) => (
              <label key={toggle.key} className="flex items-center gap-3 text-sm text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin}
                  checked={Boolean(settingsForm[toggle.key as keyof PlatformSettings])}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, [toggle.key]: e.target.checked })
                  }
                  className="w-4 h-4 accent-rose-600"
                />
                <span>{toggle.label}</span>
              </label>
            ))}
          </div>

          {isSuperAdmin && (
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold min-h-[44px]"
            >
              Salvar Configurações
            </button>
          )}
        </form>
      )}

      {/* Tab 6: Immutable Audit Logs */}
      {tab === 'logs' && (
        <section className="space-y-3">
          {auditLogs.length === 0 ? (
            <div className="py-10 text-center text-sm text-zinc-500 border border-dashed border-white/10 rounded-xl">
              Nenhuma ação administrativa ou exclusão registrada ainda.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-white/8 rounded-2xl border border-zinc-200 dark:border-white/8 bg-white dark:bg-[#13151C]">
              {auditLogs.map((log) => (
                <div key={log.id} className="p-4 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-rose-500 uppercase tracking-wide">
                      {log.action}
                    </span>
                    <span className="text-xs text-zinc-500 font-mono-num">
                      {log.actorEmail || log.actorUid} ({log.actorRole})
                    </span>
                  </div>
                  <p className="text-sm text-zinc-800 dark:text-zinc-200">{log.details}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
