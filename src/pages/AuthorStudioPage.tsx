import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  BookPlus,
  Edit3,
  FilePlus2,
  FileText,
  Images,
  PenTool,
  RefreshCw,
  Trash2,
  Upload,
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
import { db, handleFirestoreError, OperationType, recordAuditLog } from '../lib/firebase';
import {
  deleteUploadedAssets,
  generateSafeId,
  inspectAndUploadPdf,
  isAllowedImageUrl,
  LIMITS,
  sanitizeText,
  uploadValidatedImage,
} from '../lib/validation';
import {
  AgeRating,
  Chapter,
  ChapterContentType,
  MonetizationTier,
  PublicationStatus,
  ReadingMode,
  Work,
  WorkFormat,
} from '../types/platform';

export function AuthorStudioPage() {
  const {
    authReady,
    profileLoading,
    firebaseUser,
    userProfile,
    isAuthor,
    isAdmin,
    isSuperAdmin,
    platformSettings,
    works,
    firestoreWorkIds,
    categories,
    canUserDeleteChapter,
    refreshCatalog,
    refreshAuthSession,
    navigate,
    t,
  } = useApp();

  const [activeTab, setActiveTab] = useState<'works' | 'new-work' | 'new-chapter' | 'chapters'>('works');
  const [editingWork, setEditingWork] = useState<Work | null>(null);
  const [editingChapter, setEditingChapter] = useState<Chapter | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // New/Edit Work Form State
  const [title, setTitle] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [format, setFormat] = useState<WorkFormat>('webtoon');
  const [selectedGenres, setSelectedGenres] = useState<string[]>(['Ação']);
  const [ageRating, setAgeRating] = useState<AgeRating>('+12');
  const [pubStatus, setPubStatus] = useState<PublicationStatus>('ongoing');
  const [monetizationTier, setMonetizationTier] = useState<MonetizationTier>('free');
  const [workInitialType, setWorkInitialType] = useState<ChapterContentType>('images');
  const [workImageUrls, setWorkImageUrls] = useState<string[]>([]);
  const [uploadingWorkImages, setUploadingWorkImages] = useState(false);
  const [workPdfUrl, setWorkPdfUrl] = useState('');
  const [workPdfPageCount, setWorkPdfPageCount] = useState(0);
  const [workPdfFileName, setWorkPdfFileName] = useState('');
  const [workPdfChapterTitle, setWorkPdfChapterTitle] = useState('Capítulo 1 — Completo');
  const [workPdfReadingMode, setWorkPdfReadingMode] = useState<ReadingMode>('vertical');
  const [uploadingWorkPdf, setUploadingWorkPdf] = useState(false);

  // New/Replace Chapter Form State
  const [targetWorkId, setTargetWorkId] = useState('');
  const [chapterNum, setChapterNum] = useState(1);
  const [chapterTitle, setChapterTitle] = useState('');
  const [readingMode, setReadingMode] = useState<ReadingMode>('vertical');
  const [contentType, setContentType] = useState<ChapterContentType>('images');
  const [pageUrls, setPageUrls] = useState<string[]>([]);
  const [pdfUrl, setPdfUrl] = useState('');
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [uploadingFiles, setUploadingFiles] = useState(false);

  // Chapters management state
  const [managedWorkId, setManagedWorkId] = useState('');
  const [managedChapters, setManagedChapters] = useState<Chapter[]>([]);
  const [loadingChapters, setLoadingChapters] = useState(false);

  // Super Admin can manage all Firestore works; regular author manages their own works
  const myWorks = useMemo(() => {
    if (!firebaseUser) return [];
    if (isSuperAdmin) return works.filter((w) => firestoreWorkIds.has(w.id));
    return works.filter((w) => w.authorId === firebaseUser.uid);
  }, [works, firebaseUser, isSuperAdmin, firestoreWorkIds]);

  const totalViews = myWorks.reduce((acc, w) => acc + (w.viewsCount || 0), 0);
  const totalFavs = myWorks.reduce((acc, w) => acc + (w.favoritesCount || 0), 0);
  const totalChapters = myWorks.reduce((acc, w) => acc + (w.chaptersCount || 0), 0);

  const loadManagedChapters = async (workIdToLoad: string) => {
    if (!workIdToLoad || !firestoreWorkIds.has(workIdToLoad)) {
      setManagedChapters([]);
      return;
    }
    setLoadingChapters(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'works', workIdToLoad, 'chapters'), orderBy('number', 'asc'), limit(200)),
      );
      const arr: Chapter[] = [];
      snap.forEach((d) => arr.push(d.data() as Chapter));
      setManagedChapters(arr);
    } catch {
      setManagedChapters([]);
    } finally {
      setLoadingChapters(false);
    }
  };

  useEffect(() => {
    const activeWId = managedWorkId || myWorks[0]?.id || '';
    if (activeTab === 'chapters' && activeWId) {
      if (!managedWorkId) setManagedWorkId(activeWId);
      loadManagedChapters(activeWId);
    }
  }, [activeTab, managedWorkId, myWorks.length]);

  if (!authReady || (firebaseUser && profileLoading && !isAuthor)) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-20 text-center space-y-3">
        <PenTool className="w-8 h-8 text-rose-500 mx-auto animate-pulse" />
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Restaurando sua sessão e verificando seu Estúdio de Criador...
        </p>
      </main>
    );
  }

  if (!firebaseUser) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
        <PenTool className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="font-display text-2xl font-extrabold text-zinc-900 dark:text-white">
          Estúdio de Autores Independentes
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Entre com sua conta para publicar mangás, manhwas, manhuas e webtoons em imagens ou PDF.
        </p>
        <button
          type="button"
          onClick={() => navigate('/entrar')}
          className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold"
        >
          Entrar ou Criar Conta
        </button>
      </main>
    );
  }

  if (!firebaseUser.emailVerified) {
    return (
      <main className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
          Verifique seu e-mail
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Por segurança, confirme o link enviado ao seu e-mail antes de publicar obras e capítulos.
        </p>
        <button
          type="button"
          onClick={async () => {
            setErrorMsg('');
            try {
              await refreshAuthSession();
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Erro ao verificar sessão.');
            }
          }}
          className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold min-h-[44px]"
        >
          Já verifiquei meu e-mail — Atualizar
        </button>
        {errorMsg && <p className="text-xs text-rose-400">{errorMsg}</p>}
      </main>
    );
  }

  if (!isAuthor) {
    return (
      <main className="max-w-2xl mx-auto px-4 py-16 text-center space-y-5">
        <PenTool className="w-10 h-10 text-rose-500 mx-auto" />
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-zinc-900 dark:text-white">
          Publicação restrita a autores aprovados
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-lg mx-auto leading-relaxed">
          Por enquanto, apenas administradores e contas aprovadas pelo administrador podem publicar obras e capítulos na Koma.
          {userProfile?.username && (
            <>
              {' '}
              Se você já pediu autorização, aguarde o administrador alterar o perfil{' '}
              <strong className="text-zinc-900 dark:text-white">{userProfile.username}</strong> para{' '}
              <strong className="text-zinc-900 dark:text-white">Autor</strong>.
            </>
          )}
        </p>
        {statusMsg && (
          <p className="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-4 py-2.5 max-w-md mx-auto">
            {statusMsg}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={async () => {
              setStatusMsg('');
              await refreshAuthSession();
              setStatusMsg('Permissões atualizadas. Se você ainda não tem acesso, peça aprovação ao administrador.');
            }}
            className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors min-h-[44px]"
          >
            Atualizar permissão
          </button>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="px-5 py-2.5 rounded-xl border border-zinc-200 dark:border-white/10 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/5 text-sm font-semibold transition-colors min-h-[44px]"
          >
            Voltar ao início
          </button>
        </div>
      </main>
    );
  }

  const toggleGenre = (name: string) => {
    setSelectedGenres((prev) => {
      if (prev.includes(name)) {
        return prev.length > 1 ? prev.filter((g) => g !== name) : prev;
      }
      if (prev.length >= LIMITS.maxGenresPerWork) return prev;
      return [...prev, name];
    });
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const url = await uploadValidatedImage(file, 'cover', platformSettings.maxImageSizeMb);
      setCoverUrl(url);
      setStatusMsg('Capa enviada e validada com sucesso.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar capa.');
    }
  };

  const handleChapterPagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setErrorMsg('');
    setUploadingFiles(true);
    try {
      const uploaded: string[] = [];
      for (const file of files) {
        if (pageUrls.length + uploaded.length >= LIMITS.maxPagesPerChapter) break;
        const url = await uploadValidatedImage(file, 'chapter', platformSettings.maxImageSizeMb);
        uploaded.push(url);
      }
      setPageUrls((prev) => [...prev, ...uploaded]);
      setStatusMsg(`${uploaded.length} página(s) adicionada(s).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro no envio de páginas.');
    } finally {
      setUploadingFiles(false);
      e.target.value = '';
    }
  };

  const handleChapterPdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setUploadingFiles(true);
    try {
      const { url, pageCount } = await inspectAndUploadPdf(file, platformSettings.maxPdfSizeMb);
      setPdfUrl(url);
      setPdfPageCount(pageCount);
      setStatusMsg(`PDF validado (${pageCount} páginas) e enviado com sucesso.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar PDF.');
    } finally {
      setUploadingFiles(false);
      e.target.value = '';
    }
  };

  const handleWorkPdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    setUploadingWorkPdf(true);
    try {
      const { url, pageCount } = await inspectAndUploadPdf(file, platformSettings.maxPdfSizeMb);
      if (workPdfUrl && workPdfUrl !== url) {
        await deleteUploadedAssets([workPdfUrl]);
      }
      setWorkPdfUrl(url);
      setWorkPdfPageCount(pageCount);
      setWorkPdfFileName(file.name);
      if (!title.trim()) {
        const inferred = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
        if (inferred) setTitle(inferred.slice(0, LIMITS.workTitleMax));
      }
      setStatusMsg(`PDF da obra validado (${pageCount} páginas) e pronto para publicar!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar o PDF da obra.');
    } finally {
      setUploadingWorkPdf(false);
      e.target.value = '';
    }
  };

  const handleRemoveWorkPdf = async () => {
    if (workPdfUrl) {
      await deleteUploadedAssets([workPdfUrl]);
    }
    setWorkPdfUrl('');
    setWorkPdfPageCount(0);
    setWorkPdfFileName('');
  };

  const handleWorkImagesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    if (workImageUrls.length + files.length > LIMITS.maxPagesPerChapter) {
      setErrorMsg(`Máximo de ${LIMITS.maxPagesPerChapter} páginas por capítulo.`);
      e.target.value = '';
      return;
    }
    setErrorMsg('');
    setStatusMsg('');
    setUploadingWorkImages(true);
    try {
      const uploaded: string[] = [];
      for (const file of files) {
        const url = await uploadValidatedImage(file, 'chapter', platformSettings.maxImageSizeMb);
        uploaded.push(url);
      }
      setWorkImageUrls((prev) => [...prev, ...uploaded]);
      setStatusMsg(`${uploaded.length} página(s) otimizada(s) e pronta(s) para publicar!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar páginas em imagem.');
    } finally {
      setUploadingWorkImages(false);
      e.target.value = '';
    }
  };

  const moveWorkPage = (index: number, delta: number) => {
    setWorkImageUrls((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleRemoveWorkImage = async (index: number) => {
    const removedUrl = workImageUrls[index];
    setWorkImageUrls((prev) => prev.filter((_, i) => i !== index));
    if (removedUrl) {
      await deleteUploadedAssets([removedUrl]);
    }
  };

  const startEditWork = (w: Work) => {
    setEditingWork(w);
    setTitle(w.title);
    setSynopsis(w.synopsis);
    setCoverUrl(w.coverUrl);
    setFormat(w.format);
    setSelectedGenres(w.genres);
    setAgeRating(w.ageRating);
    setPubStatus(w.publicationStatus);
    setMonetizationTier(w.monetizationTier);
    setActiveTab('new-work');
    setStatusMsg('');
    setErrorMsg('');
  };

  const resetWorkForm = () => {
    setEditingWork(null);
    setTitle('');
    setSynopsis('');
    setCoverUrl('');
    setFormat('webtoon');
    setSelectedGenres(['Ação']);
    setAgeRating('+12');
    setPubStatus('ongoing');
    setMonetizationTier('free');
    setWorkInitialType('images');
    setWorkImageUrls([]);
    setWorkPdfUrl('');
    setWorkPdfPageCount(0);
    setWorkPdfFileName('');
    setWorkPdfChapterTitle('Capítulo 1 — Completo');
    setWorkPdfReadingMode('vertical');
  };

  const resetChapterForm = () => {
    setEditingChapter(null);
    setChapterTitle('');
    setPageUrls([]);
    setPdfUrl('');
    setPdfPageCount(0);
    setContentType('images');
  };

  const startReplaceChapter = (ch: Chapter) => {
    setEditingChapter(ch);
    setTargetWorkId(ch.workId);
    setChapterNum(ch.number);
    setChapterTitle(ch.title);
    setReadingMode(ch.readingMode);
    setContentType(ch.contentType || 'images');
    setPageUrls(ch.pageUrls || []);
    setPdfUrl(ch.pdfUrl || '');
    setPdfPageCount(ch.pageCount || ch.pageUrls?.length || 1);
    setActiveTab('new-chapter');
    setStatusMsg('');
    setErrorMsg('');
  };

  const handleSaveWork = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    const cleanTitle = sanitizeText(title, LIMITS.workTitleMax);
    const cleanSynopsis = sanitizeText(synopsis, LIMITS.synopsisMax);
    const cleanCover = sanitizeText(
      coverUrl || '/src/assets/images/cover_eclipse_ferro_1797483038427.jpg',
      LIMITS.urlMax,
    );

    if (!cleanTitle || !cleanSynopsis) {
      setErrorMsg('Preencha o título e a sinopse da obra.');
      return;
    }
    if (!isAllowedImageUrl(cleanCover)) {
      setErrorMsg('URL de capa inválida.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingWork) {
        await updateDoc(doc(db, 'works', editingWork.id), {
          title: cleanTitle,
          authorName: sanitizeText(
            editingWork.authorId === firebaseUser.uid
              ? userProfile?.username || firebaseUser.displayName || 'Autor'
              : editingWork.authorName,
            LIMITS.authorNameMax,
          ),
          synopsis: cleanSynopsis,
          coverUrl: cleanCover,
          format,
          genres: selectedGenres.slice(0, LIMITS.maxGenresPerWork),
          ageRating,
          publicationStatus: pubStatus,
          monetizationTier,
          coinPricePerChapter: monetizationTier === 'free' ? 0 : 10,
          updatedAt: serverTimestamp(),
        });
        setStatusMsg('Obra atualizada com sucesso!');
      } else {
        const workId = generateSafeId('work');
        await setDoc(doc(db, 'works', workId), {
          id: workId,
          title: cleanTitle,
          authorId: firebaseUser.uid,
          authorName: sanitizeText(userProfile?.username || firebaseUser.displayName || 'Autor', LIMITS.authorNameMax),
          synopsis: cleanSynopsis,
          coverUrl: cleanCover,
          format,
          genres: selectedGenres.slice(0, LIMITS.maxGenresPerWork),
          ageRating,
          publicationStatus: pubStatus,
          moderationStatus: isAdmin || isSuperAdmin ? 'approved' : 'pending',
          featured: false,
          chaptersCount: 0,
          viewsCount: 0,
          favoritesCount: 0,
          ratingSum: 0,
          ratingCount: 0,
          ratingAvg: 0,
          monetizationTier,
          coinPricePerChapter: monetizationTier === 'free' ? 0 : 10,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        let createdInitialMode: 'pdf' | 'images' | null = null;
        let initialPageCount = 0;

        if (workInitialType === 'pdf' && workPdfUrl) {
          const chId = generateSafeId('ch');
          const cleanPdfChTitle = sanitizeText(
            workPdfChapterTitle || 'Capítulo 1 — Completo',
            LIMITS.chapterTitleMax,
          );
          initialPageCount = Math.max(1, workPdfPageCount);
          await setDoc(doc(db, 'works', workId, 'chapters', chId), {
            id: chId,
            workId,
            authorId: firebaseUser.uid,
            number: 1,
            title: cleanPdfChTitle,
            readingMode: workPdfReadingMode,
            contentType: 'pdf',
            pdfUrl: workPdfUrl,
            pageCount: initialPageCount,
            pageUrls: [],
            viewsCount: 0,
            isLocked: false,
            coinCost: 0,
            publishedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'works', workId), {
            chaptersCount: 1,
            updatedAt: serverTimestamp(),
          });
          createdInitialMode = 'pdf';
        } else if (workInitialType === 'images' && workImageUrls.length > 0) {
          const chId = generateSafeId('ch');
          const cleanImgChTitle = sanitizeText(
            workPdfChapterTitle || 'Capítulo 1',
            LIMITS.chapterTitleMax,
          );
          const safePages = workImageUrls.slice(0, LIMITS.maxPagesPerChapter);
          initialPageCount = safePages.length;
          await setDoc(doc(db, 'works', workId, 'chapters', chId), {
            id: chId,
            workId,
            authorId: firebaseUser.uid,
            number: 1,
            title: cleanImgChTitle,
            readingMode: workPdfReadingMode,
            contentType: 'images',
            pageCount: initialPageCount,
            pageUrls: safePages,
            viewsCount: 0,
            isLocked: false,
            coinCost: 0,
            publishedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'works', workId), {
            chaptersCount: 1,
            updatedAt: serverTimestamp(),
          });
          createdInitialMode = 'images';
        }

        await recordAuditLog({
          actorRole: userProfile?.role || 'author',
          action: 'work_created',
          targetType: 'work',
          targetId: workId,
          workId,
          details: createdInitialMode
            ? `Obra em ${createdInitialMode.toUpperCase()} criada: "${cleanTitle}" (${initialPageCount} páginas).`
            : `Obra criada: "${cleanTitle}"`,
        });

        setStatusMsg(
          createdInitialMode === 'pdf'
            ? isAdmin || isSuperAdmin
              ? `Obra "${cleanTitle}" publicada em PDF (${initialPageCount} páginas) e aprovada!`
              : `Obra "${cleanTitle}" em PDF (${initialPageCount} páginas) enviada para aprovação da moderação!`
            : createdInitialMode === 'images'
              ? isAdmin || isSuperAdmin
                ? `Obra "${cleanTitle}" publicada com ${initialPageCount} página(s) em imagem e aprovada!`
                : `Obra "${cleanTitle}" com ${initialPageCount} página(s) em imagem enviada para aprovação da moderação!`
              : isAdmin || isSuperAdmin
                ? 'Obra publicada e aprovada!'
                : 'Obra criada e enviada para aprovação da moderação! Você já pode adicionar capítulos.',
        );
      }
      resetWorkForm();
      await refreshCatalog();
      setActiveTab('works');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'works');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishOrReplaceChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    const selectedWork = myWorks.find((w) => w.id === targetWorkId) || myWorks[0];
    if (!selectedWork) {
      setErrorMsg('Crie uma obra primeiro antes de publicar um capítulo.');
      return;
    }

    const resolvedChapterNum = Math.max(0, Number(chapterNum) || 1);
    const cleanChTitle =
      sanitizeText(chapterTitle, LIMITS.chapterTitleMax) || `Capítulo ${resolvedChapterNum}`;

    if (contentType === 'pdf' && !pdfUrl) {
      setErrorMsg('Envie um arquivo PDF válido para este capítulo.');
      return;
    }
    if (contentType === 'images' && pageUrls.length === 0) {
      setErrorMsg('Envie pelo menos 1 página de imagem (JPG, PNG ou WEBP).');
      return;
    }

    const resolvedPageCount = contentType === 'pdf' ? Math.max(1, pdfPageCount) : pageUrls.length;
    setSubmitting(true);

    try {
      if (editingChapter) {
        const oldFilesToClean: string[] = [];
        if (editingChapter.pdfUrl && editingChapter.pdfUrl !== pdfUrl) {
          oldFilesToClean.push(editingChapter.pdfUrl);
        }
        for (const oldImg of editingChapter.pageUrls || []) {
          if (contentType === 'pdf' || !pageUrls.includes(oldImg)) {
            oldFilesToClean.push(oldImg);
          }
        }

        await updateDoc(doc(db, 'works', selectedWork.id, 'chapters', editingChapter.id), {
          number: resolvedChapterNum,
          title: cleanChTitle,
          readingMode,
          contentType,
          pdfUrl: contentType === 'pdf' ? pdfUrl : '',
          pageCount: resolvedPageCount,
          pageUrls: contentType === 'images' ? pageUrls.slice(0, LIMITS.maxPagesPerChapter) : [],
          updatedAt: serverTimestamp(),
        });

        await deleteUploadedAssets(oldFilesToClean);
        await recordAuditLog({
          actorRole: userProfile?.role || 'author',
          action: 'chapter_replaced',
          targetType: 'chapter',
          targetId: editingChapter.id,
          workId: selectedWork.id,
          details: `Capítulo ${chapterNum} ("${cleanChTitle}") substituído em "${selectedWork.title}" (${contentType.toUpperCase()}).`,
        });

        setStatusMsg(`Capítulo ${chapterNum} atualizado/substituído com sucesso!`);
        resetChapterForm();
        setManagedWorkId(selectedWork.id);
        setActiveTab('chapters');
        await loadManagedChapters(selectedWork.id);
      } else {
        const chId = generateSafeId('ch');
        await setDoc(doc(db, 'works', selectedWork.id, 'chapters', chId), {
          id: chId,
          workId: selectedWork.id,
          authorId: selectedWork.authorId,
          number: resolvedChapterNum,
          title: cleanChTitle,
          readingMode,
          contentType,
          ...(contentType === 'pdf' ? { pdfUrl } : {}),
          pageCount: resolvedPageCount,
          pageUrls: contentType === 'images' ? pageUrls.slice(0, LIMITS.maxPagesPerChapter) : [],
          viewsCount: 0,
          isLocked: false,
          coinCost: 0,
          publishedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await updateDoc(doc(db, 'works', selectedWork.id), {
          chaptersCount: (selectedWork.chaptersCount || 0) + 1,
          updatedAt: serverTimestamp(),
        });

        resetChapterForm();
        setChapterNum((n) => n + 1);
        await refreshCatalog();
        setStatusMsg(`Capítulo publicado em "${selectedWork.title}"!`);
        setActiveTab('works');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `works/${selectedWork.id}/chapters`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteChapter = async (ch: Chapter) => {
    const parentWork = works.find((w) => w.id === ch.workId);
    if (!canUserDeleteChapter(ch, parentWork)) {
      setErrorMsg('Você não tem permissão para excluir este capítulo.');
      return;
    }

    setErrorMsg('');
    setStatusMsg('');
    try {
      await deleteDoc(doc(db, 'works', ch.workId, 'chapters', ch.id));
      if (parentWork) {
        await updateDoc(doc(db, 'works', ch.workId), {
          chaptersCount: Math.max(0, (parentWork.chaptersCount || 1) - 1),
          updatedAt: serverTimestamp(),
        });
      }
      const filesToClean = [...(ch.pageUrls || []), ...(ch.pdfUrl ? [ch.pdfUrl] : [])];
      await deleteUploadedAssets(filesToClean);
      await recordAuditLog({
        actorRole: userProfile?.role || 'author',
        action: 'chapter_deleted',
        targetType: 'chapter',
        targetId: ch.id,
        workId: ch.workId,
        details: `Capítulo ${ch.number} ("${ch.title}") excluído da obra "${parentWork?.title || ch.workId}".`,
      });
      await loadManagedChapters(ch.workId);
      await refreshCatalog();
      setStatusMsg(`Capítulo ${ch.number} excluído e registrado no histórico administrativo.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `works/${ch.workId}/chapters/${ch.id}`);
    }
  };

  const movePage = (idx: number, dir: -1 | 1) => {
    setPageUrls((prev) => {
      const next = [...prev];
      const swap = idx + dir;
      if (swap < 0 || swap >= next.length) return prev;
      [next[idx], next[swap]] = [next[swap], next[idx]];
      return next;
    });
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-zinc-900 dark:text-white">
            Estúdio de Autores
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Crie séries, publique capítulos em imagens ou PDF, substitua arquivos e acompanhe leituras.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              resetWorkForm();
              setActiveTab('new-work');
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold min-h-[40px]"
          >
            <BookPlus className="w-4 h-4" />
            <span>Nova Obra</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetChapterForm();
              if (myWorks[0] && !targetWorkId) setTargetWorkId(myWorks[0].id);
              setActiveTab('new-chapter');
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-100 dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 text-xs font-semibold min-h-[40px]"
          >
            <FilePlus2 className="w-4 h-4 text-rose-500" />
            <span>Publicar Capítulo</span>
          </button>
        </div>
      </div>

      {/* Author Metrics Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Obras disponíveis', value: myWorks.length },
          { label: 'Capítulos publicados', value: totalChapters },
          { label: 'Leituras totais', value: totalViews.toLocaleString('pt-BR') },
          { label: 'Favoritos', value: totalFavs.toLocaleString('pt-BR') },
        ].map((stat) => (
          <div
            key={stat.label}
            className="p-4 rounded-xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 space-y-1"
          >
            <div className="text-xs text-zinc-500 dark:text-zinc-400">{stat.label}</div>
            <div className="font-display text-2xl font-bold tabular-nums text-zinc-900 dark:text-white">
              {stat.value}
            </div>
          </div>
        ))}
      </section>

      {/* Studio Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-zinc-200 dark:border-white/8 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('works')}
          className={`px-4 py-2 rounded-lg text-xs font-medium min-h-[38px] ${
            activeTab === 'works' ? 'bg-rose-600 text-white' : 'text-zinc-500 hover:text-white'
          }`}
        >
          Minhas Obras ({myWorks.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('new-work')}
          className={`px-4 py-2 rounded-lg text-xs font-medium min-h-[38px] ${
            activeTab === 'new-work' ? 'bg-rose-600 text-white' : 'text-zinc-500 hover:text-white'
          }`}
        >
          {editingWork ? 'Editar Obra' : 'Criar Nova Obra'}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('new-chapter')}
          className={`px-4 py-2 rounded-lg text-xs font-medium min-h-[38px] ${
            activeTab === 'new-chapter' ? 'bg-rose-600 text-white' : 'text-zinc-500 hover:text-white'
          }`}
        >
          {editingChapter ? 'Substituir Capítulo' : 'Publicar Capítulo'}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('chapters')}
          className={`px-4 py-2 rounded-lg text-xs font-medium min-h-[38px] ${
            activeTab === 'chapters' ? 'bg-rose-600 text-white' : 'text-zinc-500 hover:text-white'
          }`}
        >
          Gerenciar Capítulos
        </button>
      </div>

      {statusMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
          {errorMsg}
        </div>
      )}

      {/* Tab 1: My Works List */}
      {activeTab === 'works' && (
        <section className="space-y-4">
          {myWorks.length === 0 ? (
            <div className="py-12 text-center rounded-2xl border border-dashed border-zinc-300 dark:border-white/10 space-y-3">
              <BarChart3 className="w-8 h-8 text-zinc-500 mx-auto" />
              <p className="text-sm text-zinc-500">Você ainda não publicou nenhuma obra.</p>
              <button
                type="button"
                onClick={() => setActiveTab('new-work')}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold"
              >
                Criar primeira obra
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {myWorks.map((w) => (
                <div
                  key={w.id}
                  className="p-4 rounded-xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <img
                      src={w.coverUrl}
                      alt={w.title}
                      referrerPolicy="no-referrer"
                      className="w-14 h-20 rounded-lg object-cover bg-zinc-900 shrink-0"
                    />
                    <div className="min-w-0 space-y-1">
                      <button
                        type="button"
                        onClick={() => navigate(`/obra/${w.id}`)}
                        className="font-display text-base font-bold text-zinc-900 dark:text-white hover:text-rose-500 truncate block"
                      >
                        {w.title}
                      </button>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap gap-2 tabular-nums">
                        <span>{t.formats[w.format]}</span>
                        <span>·</span>
                        <span>{w.chaptersCount} caps</span>
                        <span>·</span>
                        <span>{w.viewsCount} leituras</span>
                        <span>·</span>
                        <span
                          className={
                            w.moderationStatus === 'approved'
                              ? 'text-emerald-500'
                              : w.moderationStatus === 'pending'
                                ? 'text-amber-400'
                                : 'text-rose-400'
                          }
                        >
                          {t.moderation[w.moderationStatus]}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditWork(w)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-100 dark:bg-white/5 hover:bg-zinc-200 dark:hover:bg-white/10 text-xs font-medium min-h-[38px]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setManagedWorkId(w.id);
                        setActiveTab('chapters');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-100 dark:bg-white/5 hover:bg-zinc-200 dark:hover:bg-white/10 text-xs font-medium min-h-[38px]"
                    >
                      <span>Capítulos</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        resetChapterForm();
                        setTargetWorkId(w.id);
                        setChapterNum((w.chaptersCount || 0) + 1);
                        setReadingMode('vertical');
                        setActiveTab('new-chapter');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold min-h-[38px]"
                    >
                      <FilePlus2 className="w-3.5 h-3.5" />
                      <span>+ Capítulo</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Create / Edit Work */}
      {activeTab === 'new-work' && (
        <form
          onSubmit={handleSaveWork}
          className="max-w-3xl p-6 rounded-2xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 space-y-5"
        >
          <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
            {editingWork ? `Editando: ${editingWork.title}` : 'Cadastrar Nova Obra'}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <label className="text-xs font-medium text-zinc-500">Título da obra</label>
              <input
                type="text"
                required
                maxLength={LIMITS.workTitleMax}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex: Lâmina de Obsidiana"
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-500">Formato</label>
              <select
                value={format}
                onChange={(e) => {
                  const nextFormat = e.target.value as WorkFormat;
                  setFormat(nextFormat);
                  if (!editingWork) {
                    setWorkPdfReadingMode('vertical');
                  }
                }}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
              >
                <option value="webtoon">Webtoon</option>
                <option value="manga">Mangá</option>
                <option value="manhwa">Manhwa</option>
                <option value="manhua">Manhua</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-500">Classificação indicativa</label>
              <select
                value={ageRating}
                onChange={(e) => setAgeRating(e.target.value as AgeRating)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
              >
                <option value="Livre">Livre</option>
                <option value="+12">+12</option>
                <option value="+14">+14</option>
                <option value="+16">+16</option>
                <option value="+18">+18</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-500">Estado da publicação</label>
              <select
                value={pubStatus}
                onChange={(e) => setPubStatus(e.target.value as PublicationStatus)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
              >
                <option value="ongoing">Em andamento</option>
                <option value="completed">Concluído</option>
                <option value="hiatus">Em hiato</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-500">
                Modelo futuro (Monetização v2)
              </label>
              <select
                value={monetizationTier}
                onChange={(e) => setMonetizationTier(e.target.value as MonetizationTier)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
              >
                <option value="free">Gratuito</option>
                <option value="freemium">Freemium (Capítulos antecipados)</option>
                <option value="premium">Premium (Assinantes)</option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-zinc-500">
              Gêneros (selecione de 1 a {LIMITS.maxGenresPerWork})
            </label>
            <div className="flex flex-wrap gap-2">
              {categories.map((cat) => {
                const active = selectedGenres.includes(cat.name);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => toggleGenre(cat.name)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      active
                        ? 'bg-rose-600 text-white'
                        : 'bg-zinc-100 dark:bg-[#0B0C10] text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-white/10'
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-medium text-zinc-500">
              Capa da obra (JPG, PNG ou WEBP até {platformSettings.maxImageSizeMb} MB)
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-100 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-xs font-medium cursor-pointer hover:border-rose-500/40">
                <Upload className="w-4 h-4 text-rose-500" />
                <span>Enviar arquivo de capa</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleCoverUpload}
                  className="hidden"
                />
              </label>
              <input
                type="url"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="Ou cole uma URL segura..."
                className="flex-1 min-w-[220px] px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-xs"
              />
            </div>
            {coverUrl && (
              <img
                src={coverUrl}
                alt="Prévia da capa"
                referrerPolicy="no-referrer"
                className="w-24 h-32 object-cover rounded-lg border border-white/10 mt-2"
              />
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-500">Sinopse</label>
            <textarea
              rows={4}
              required
              maxLength={LIMITS.synopsisMax}
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              placeholder="Apresente o mundo, os protagonistas e o conflito principal da história..."
              className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
            />
          </div>

          {!editingWork && (
            <div className="p-4 sm:p-5 rounded-xl bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 space-y-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-white">
                  <Images className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>Publicar Capítulo 1 agora (opcional)</span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Escolha <strong>Imagens</strong> (recomendado — comprimidas automaticamente para WebP, rendendo muito mais espaço) ou <strong>PDF</strong>. Você também pode publicar novos capítulos depois.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 max-w-md">
                <button
                  type="button"
                  onClick={() => setWorkInitialType('images')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors min-h-[42px] ${
                    workInitialType === 'images'
                      ? 'bg-rose-600 border-rose-500 text-white'
                      : 'bg-white dark:bg-[#13151C] border-zinc-200 dark:border-white/10 text-zinc-500'
                  }`}
                >
                  <Images className="w-4 h-4 shrink-0" />
                  <span>Imagens (WebP)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWorkInitialType('pdf')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors min-h-[42px] ${
                    workInitialType === 'pdf'
                      ? 'bg-rose-600 border-rose-500 text-white'
                      : 'bg-white dark:bg-[#13151C] border-zinc-200 dark:border-white/10 text-zinc-500'
                  }`}
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>Documento PDF</span>
                </button>
              </div>

              {workInitialType === 'images' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-[#13151C] border border-dashed border-zinc-300 dark:border-white/20 text-xs font-semibold cursor-pointer hover:border-rose-500/50 transition-colors min-h-[42px]">
                      <Upload className="w-4 h-4 text-rose-500" />
                      <span>
                        {uploadingWorkImages
                          ? 'Otimizando e enviando...'
                          : workImageUrls.length > 0
                            ? 'Adicionar mais páginas'
                            : 'Selecionar imagens (JPG/PNG/WEBP)'}
                      </span>
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleWorkImagesUpload}
                        disabled={uploadingWorkImages}
                        className="hidden"
                      />
                    </label>
                    <span className="text-[11px] text-zinc-500">
                      Até {platformSettings.maxImageSizeMb} MB por imagem (máx. {LIMITS.maxPagesPerChapter} páginas)
                    </span>
                  </div>

                  {workImageUrls.length > 0 && (
                    <div className="space-y-3 pt-1">
                      <div className="text-xs text-zinc-400 tabular-nums">
                        {workImageUrls.length} página(s) prontas (use as setas para reordenar):
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {workImageUrls.map((url, idx) => (
                          <div
                            key={`${url}_${idx}`}
                            className="rounded-lg bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 p-2 space-y-2"
                          >
                            <img
                              src={url}
                              alt={`Página ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-28 object-cover rounded"
                            />
                            <div className="flex items-center justify-between text-xs text-zinc-400">
                              <span className="font-mono-num">#{idx + 1}</span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => moveWorkPage(idx, -1)}
                                  className="p-1 hover:text-white"
                                  aria-label="Mover para cima"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveWorkPage(idx, 1)}
                                  className="p-1 hover:text-white"
                                  aria-label="Mover para baixo"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveWorkImage(idx)}
                                  className="p-1 hover:text-rose-500"
                                  aria-label="Remover página"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-[#13151C] border border-dashed border-zinc-300 dark:border-white/20 text-xs font-semibold cursor-pointer hover:border-rose-500/50 transition-colors min-h-[42px]">
                      <Upload className="w-4 h-4 text-rose-500" />
                      <span>
                        {uploadingWorkPdf
                          ? 'Validando páginas do PDF...'
                          : workPdfUrl
                            ? 'Substituir arquivo PDF'
                            : `Selecionar PDF (máx. ${platformSettings.maxPdfSizeMb} MB)`}
                      </span>
                      <input
                        type="file"
                        accept="application/pdf,.pdf"
                        onChange={handleWorkPdfUpload}
                        disabled={uploadingWorkPdf}
                        className="hidden"
                      />
                    </label>

                    {workPdfUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveWorkPdf}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs text-rose-400 hover:bg-rose-500/10 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remover PDF</span>
                      </button>
                    )}
                  </div>

                  {workPdfUrl && (
                    <div className="p-3 rounded-lg bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                        <span className="text-zinc-800 dark:text-zinc-200 truncate">
                          {workPdfFileName || workPdfUrl}
                        </span>
                      </div>
                      <span className="text-emerald-500 font-mono-num shrink-0">
                        {workPdfPageCount} {workPdfPageCount === 1 ? 'página' : 'páginas'}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {(workInitialType === 'pdf' ? Boolean(workPdfUrl) : workImageUrls.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-zinc-500">
                      Título do capítulo/volume inicial (opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={LIMITS.chapterTitleMax}
                      value={workPdfChapterTitle}
                      onChange={(e) => setWorkPdfChapterTitle(e.target.value)}
                      placeholder="Ex: Volume Único ou deixe em branco"
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-zinc-500">
                      Modo de leitura padrão
                    </label>
                    <select
                      value={workPdfReadingMode}
                      onChange={(e) => setWorkPdfReadingMode(e.target.value as ReadingMode)}
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 text-xs"
                    >
                      <option value="vertical">Vertical contínuo (Webtoon)</option>
                      <option value="horizontal">Horizontal por página (Mangá)</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting || uploadingWorkPdf || uploadingWorkImages}
              className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-sm font-semibold min-h-[44px]"
            >
              {submitting
                ? 'Salvando...'
                : editingWork
                  ? 'Atualizar Obra'
                  : workInitialType === 'pdf' && workPdfUrl
                    ? 'Publicar Obra em PDF'
                    : workInitialType === 'images' && workImageUrls.length > 0
                      ? `Publicar Obra (${workImageUrls.length} pág.)`
                      : 'Publicar Obra'}
            </button>
            {editingWork && (
              <button
                type="button"
                onClick={() => {
                  resetWorkForm();
                  setActiveTab('works');
                }}
                className="px-4 py-2.5 rounded-xl text-sm text-zinc-500 hover:text-white"
              >
                Cancelar
              </button>
            )}
          </div>
        </form>
      )}

      {/* Tab 3: Publish or Replace Chapter (Images OR PDF) */}
      {activeTab === 'new-chapter' && (
        <form
          onSubmit={handlePublishOrReplaceChapter}
          className="max-w-3xl p-6 rounded-2xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 space-y-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
              {editingChapter
                ? `Substituir Arquivo — Cap. ${editingChapter.number}`
                : 'Publicar Novo Capítulo'}
            </h2>
            {editingChapter && (
              <button
                type="button"
                onClick={() => {
                  resetChapterForm();
                  setActiveTab('chapters');
                }}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Cancelar edição
              </button>
            )}
          </div>

          {myWorks.length === 0 ? (
            <p className="text-sm text-zinc-500">
              Você precisa criar uma obra primeiro na aba "Criar Nova Obra".
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-medium text-zinc-500">Obra</label>
                  <select
                    disabled={Boolean(editingChapter)}
                    value={targetWorkId || myWorks[0]?.id || ''}
                    onChange={(e) => setTargetWorkId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm disabled:opacity-60"
                  >
                    {myWorks.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.title} ({w.chaptersCount} caps)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-500">Número do capítulo</label>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    required
                    value={chapterNum}
                    onChange={(e) => setChapterNum(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-500">Modo de leitura padrão</label>
                  <select
                    value={readingMode}
                    onChange={(e) => setReadingMode(e.target.value as ReadingMode)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
                  >
                    <option value="vertical">Webtoon (Vertical contínuo)</option>
                    <option value="horizontal">Mangá (Horizontal por página)</option>
                  </select>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-medium text-zinc-500">
                    Título do capítulo (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={LIMITS.chapterTitleMax}
                    value={chapterTitle}
                    onChange={(e) => setChapterTitle(e.target.value)}
                    placeholder={`Opcional — se ficar em branco, será "Capítulo ${Math.max(0, Number(chapterNum) || 1)}"`}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
                  />
                </div>
              </div>

              {/* Format Switcher: Images vs PDF */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-zinc-500 block">
                  Formato do arquivo do capítulo
                </label>
                <div className="grid grid-cols-2 gap-3 max-w-md">
                  <button
                    type="button"
                    onClick={() => setContentType('images')}
                    className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border text-xs font-semibold transition-colors min-h-[42px] ${
                      contentType === 'images'
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-zinc-50 dark:bg-[#0B0C10] border-zinc-200 dark:border-white/10 text-zinc-500'
                    }`}
                  >
                    <Images className="w-4 h-4" />
                    <span>Imagens (JPG/PNG/WEBP)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setContentType('pdf')}
                    className={`flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border text-xs font-semibold transition-colors min-h-[42px] ${
                      contentType === 'pdf'
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-zinc-50 dark:bg-[#0B0C10] border-zinc-200 dark:border-white/10 text-zinc-500'
                    }`}
                  >
                    <FileText className="w-4 h-4" />
                    <span>Documento PDF</span>
                  </button>
                </div>
              </div>

              {contentType === 'pdf' ? (
                <div className="space-y-3">
                  <label className="text-xs font-medium text-zinc-500 block">
                    Arquivo PDF do capítulo (máximo {platformSettings.maxPdfSizeMb} MB, qualidade original preservada)
                  </label>
                  <label className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-zinc-100 dark:bg-[#0B0C10] border border-dashed border-zinc-300 dark:border-white/20 text-xs font-medium cursor-pointer hover:border-rose-500/50">
                    <Upload className="w-4 h-4 text-rose-500" />
                    <span>
                      {uploadingFiles
                        ? 'Validando páginas do PDF...'
                        : pdfUrl
                          ? 'Substituir arquivo PDF'
                          : 'Selecionar arquivo PDF'}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={handleChapterPdfUpload}
                      className="hidden"
                    />
                  </label>
                  {pdfUrl && (
                    <div className="p-3.5 rounded-xl bg-[#0B0C10] border border-white/10 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-rose-500 shrink-0" />
                        <span className="text-zinc-200 truncate">{pdfUrl}</span>
                      </div>
                      <span className="text-emerald-400 font-mono-num shrink-0">
                        {pdfPageCount} páginas
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="text-xs font-medium text-zinc-500 block">
                    Páginas do capítulo (JPG, PNG ou WEBP até {platformSettings.maxImageSizeMb} MB por imagem)
                  </label>
                  <label className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-zinc-100 dark:bg-[#0B0C10] border border-dashed border-zinc-300 dark:border-white/20 text-xs font-medium cursor-pointer hover:border-rose-500/50">
                    <Upload className="w-4 h-4 text-rose-500" />
                    <span>{uploadingFiles ? 'Validando e enviando...' : 'Selecionar imagens das páginas'}</span>
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleChapterPagesUpload}
                      className="hidden"
                    />
                  </label>

                  {pageUrls.length > 0 && (
                    <div className="space-y-2 pt-2">
                      <div className="text-xs text-zinc-400 tabular-nums">
                        {pageUrls.length} página(s) prontas (use as setas para reordenar):
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {pageUrls.map((url, idx) => (
                          <div
                            key={`${url}_${idx}`}
                            className="rounded-lg bg-[#0B0C10] border border-white/10 p-2 space-y-2"
                          >
                            <img
                              src={url}
                              alt={`Página ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-28 object-cover rounded"
                            />
                            <div className="flex items-center justify-between text-xs text-zinc-400">
                              <span className="font-mono-num">#{idx + 1}</span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => movePage(idx, -1)}
                                  className="p-1 hover:text-white"
                                  aria-label="Mover para cima"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => movePage(idx, 1)}
                                  className="p-1 hover:text-white"
                                  aria-label="Mover para baixo"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPageUrls((p) => p.filter((_, i) => i !== idx))}
                                  className="p-1 hover:text-rose-500"
                                  aria-label="Remover página"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || uploadingFiles}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-sm font-semibold min-h-[44px]"
              >
                {submitting
                  ? 'Salvando...'
                  : editingChapter
                    ? 'Salvar Substituição'
                    : 'Publicar Capítulo'}
              </button>
            </>
          )}
        </form>
      )}

      {/* Tab 4: Chapter Management (Replace & Strict Permission Delete) */}
      {activeTab === 'chapters' && (
        <section className="space-y-4">
          <div className="max-w-md space-y-1.5">
            <label className="text-xs font-medium text-zinc-500">Selecionar obra</label>
            <select
              value={managedWorkId}
              onChange={(e) => setManagedWorkId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 text-sm"
            >
              {myWorks.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title}
                </option>
              ))}
            </select>
          </div>

          {loadingChapters ? (
            <p className="text-sm text-zinc-500">Carregando capítulos...</p>
          ) : managedChapters.length === 0 ? (
            <div className="py-10 text-center rounded-2xl border border-dashed border-white/10 text-sm text-zinc-500">
              Nenhum capítulo publicado nesta obra ainda.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-white/8 rounded-2xl border border-zinc-200 dark:border-white/8 bg-white dark:bg-[#13151C]">
              {managedChapters.map((ch) => {
                const parentWork = works.find((w) => w.id === ch.workId);
                const allowDelete = canUserDeleteChapter(ch, parentWork);
                return (
                  <div
                    key={ch.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="font-display text-sm font-bold text-zinc-900 dark:text-white truncate">
                        Cap. {ch.number} — {ch.title}
                      </div>
                      <div className="text-xs text-zinc-500 tabular-nums">
                        Formato: {ch.contentType === 'pdf' ? 'PDF' : 'Imagens'} ·{' '}
                        {ch.pageCount || ch.pageUrls?.length || 1} páginas
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => navigate(`/ler/${ch.workId}/${ch.id}`)}
                        className="px-3 py-2 rounded-lg bg-zinc-100 dark:bg-white/5 hover:bg-zinc-200 dark:hover:bg-white/10 text-xs font-medium"
                      >
                        Abrir no leitor
                      </button>
                      <button
                        type="button"
                        onClick={() => startReplaceChapter(ch)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-100 dark:bg-white/5 hover:bg-zinc-200 dark:hover:bg-white/10 text-xs font-medium"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-rose-500" />
                        <span>Substituir arquivo</span>
                      </button>
                      {allowDelete && (
                        <button
                          type="button"
                          onClick={() => handleDeleteChapter(ch)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 text-xs font-medium"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Excluir</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
