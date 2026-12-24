import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  Flag,
  Heart,
  Star,
  User as UserIcon,
} from 'lucide-react';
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
} from 'firebase/firestore';
import { useApp } from '../contexts/AppContext';
import { WorkCover } from '../components/WorkCard';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { applyPageSeo } from '../lib/seo';
import { generateSafeId, LIMITS, sanitizeText } from '../lib/validation';
import { Chapter, ReportReason } from '../types/platform';

const LOCAL_RATINGS_KEY = 'koma_local_ratings_v1';

export function WorkDetailPage({ workId }: { workId: string }) {
  const {
    works,
    firestoreWorkIds,
    favorites,
    history,
    toggleFavorite,
    navigate,
    t,
    firebaseUser,
    userProfile,
    refreshCatalog,
  } = useApp();

  const work = useMemo(() => works.find((w) => w.id === workId) || null, [works, workId]);

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [loadingChapters, setLoadingChapters] = useState(true);
  const [userRating, setUserRating] = useState<number>(0);
  const [ratingMessage, setRatingMessage] = useState('');

  // Report modal state
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState<ReportReason>('inappropriate');
  const [reportDetails, setReportDetails] = useState('');
  const [reportFeedback, setReportFeedback] = useState('');

  useEffect(() => {
    if (!work) return;
    let active = true;

    async function loadChapters() {
      setLoadingChapters(true);
      if (firestoreWorkIds.has(work!.id)) {
        try {
          const chSnap = await getDocs(
            query(collection(db, 'works', work!.id, 'chapters'), orderBy('number', 'asc'), limit(200)),
          );
          const loaded: Chapter[] = [];
          chSnap.forEach((d) => loaded.push(d.data() as Chapter));
          if (active) {
            setChapters(loaded);
          }
        } catch (err) {
          console.warn('Erro ao carregar capítulos:', err);
          if (active) setChapters([]);
        }
      } else {
        if (active) setChapters([]);
      }
      if (active) setLoadingChapters(false);
    }

    loadChapters();
    return () => {
      active = false;
    };
  }, [work, firestoreWorkIds]);

  // Load current user's rating for this work
  useEffect(() => {
    if (!work) return;
    try {
      const localMap = JSON.parse(localStorage.getItem(LOCAL_RATINGS_KEY) || '{}');
      if (localMap[work.id]) setUserRating(localMap[work.id]);
    } catch {
      // Ignore
    }

    const uid = auth.currentUser?.uid;
    if (uid && auth.currentUser?.emailVerified && firestoreWorkIds.has(work.id)) {
      getDoc(doc(db, 'works', work.id, 'ratings', uid))
        .then((snap) => {
          if (snap.exists()) {
            setUserRating((snap.data() as { score: number }).score);
          }
        })
        .catch(() => {});
    }
  }, [work, firestoreWorkIds, firebaseUser]);

  useEffect(() => {
    if (!work) return;
    const url = `${window.location.origin}/obra/${work.id}`;
    const desc =
      work.synopsis?.trim() ||
      `Leia ${work.title}, ${t.formats[work.format]} de ${work.authorName}, online na Koma.`;
    const jsonLd: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'ComicSeries',
      name: work.title,
      description: desc.slice(0, 300),
      url,
      inLanguage: 'pt-BR',
      genre: work.genres,
      author: {
        '@type': 'Person',
        name: work.authorName,
      },
      numberOfEpisodes: chapters.length || work.chaptersCount || 0,
    };
    if (work.coverUrl) {
      jsonLd.image = new URL(work.coverUrl, window.location.origin).href;
    }
    if (work.ratingCount > 0 && work.ratingAvg > 0) {
      jsonLd.aggregateRating = {
        '@type': 'AggregateRating',
        ratingValue: Number(work.ratingAvg.toFixed(1)),
        ratingCount: work.ratingCount,
        bestRating: 5,
        worstRating: 1,
      };
    }

    applyPageSeo({
      title: `${work.title} — Ler ${t.formats[work.format]} na Koma`,
      description: desc,
      canonicalPath: `/obra/${work.id}`,
      imageUrl: work.coverUrl,
      ogType: 'book',
      robots: work.moderationStatus === 'approved' ? 'index, follow' : 'noindex, nofollow',
      jsonLd,
    });
  }, [work, chapters.length, t.formats]);

  if (!work) {
    return (
      <main className="max-w-4xl mx-auto px-4 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-zinc-900 dark:text-white">
          Obra não encontrada
        </h1>
        <button
          type="button"
          onClick={() => navigate('/catalogo')}
          className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-medium"
        >
          Voltar ao catálogo
        </button>
      </main>
    );
  }

  const isFav = Boolean(favorites[work.id]?.following);
  const lastRead = history[work.id];
  const firstChapter = chapters[0];
  const continueChapter = lastRead
    ? chapters.find((c) => c.id === lastRead.chapterId) || firstChapter
    : firstChapter;

  const handleRate = async (score: number) => {
    const prevScore = userRating;
    setUserRating(score);
    try {
      const localMap = JSON.parse(localStorage.getItem(LOCAL_RATINGS_KEY) || '{}');
      localMap[work.id] = score;
      localStorage.setItem(LOCAL_RATINGS_KEY, JSON.stringify(localMap));
    } catch {
      // Ignore
    }

    const uid = auth.currentUser?.uid;
    if (uid && auth.currentUser?.emailVerified && firestoreWorkIds.has(work.id)) {
      try {
        await setDoc(doc(db, 'works', work.id, 'ratings', uid), {
          userId: uid,
          workId: work.id,
          score,
          updatedAt: serverTimestamp(),
        });
        const newCount = prevScore > 0 ? work.ratingCount : work.ratingCount + 1;
        const newSum = Math.max(0, work.ratingSum - prevScore + score);
        const newAvg = Number((newSum / Math.max(1, newCount)).toFixed(2));
        await updateDoc(doc(db, 'works', work.id), {
          ratingSum: newSum,
          ratingCount: newCount,
          ratingAvg: newAvg,
          updatedAt: serverTimestamp(),
        });
        await refreshCatalog();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `works/${work.id}/ratings/${uid}`);
      }
    }
    setRatingMessage(`Sua nota (${score}/5) foi salva.`);
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !firebaseUser.emailVerified) {
      setReportFeedback('Faça login com uma conta verificada para enviar uma denúncia.');
      return;
    }
    const cleanDetails = sanitizeText(reportDetails, LIMITS.reportDetailsMax);
    if (!cleanDetails) {
      setReportFeedback('Descreva o motivo da denúncia.');
      return;
    }
    const reportId = generateSafeId('rep');
    try {
      await setDoc(doc(db, 'reports', reportId), {
        id: reportId,
        reporterId: firebaseUser.uid,
        reporterName: (userProfile?.username || firebaseUser.displayName || 'Leitor').slice(0, 60),
        targetType: 'work',
        targetId: work.id,
        workId: work.id,
        reason: reportReason,
        details: cleanDetails,
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setReportFeedback('Denúncia registrada para análise da moderação.');
      setReportDetails('');
      setTimeout(() => {
        setShowReportModal(false);
        setReportFeedback('');
      }, 1500);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `reports/${reportId}`);
    }
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-10">
      <button
        type="button"
        onClick={() => navigate('/catalogo')}
        className="inline-flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Voltar ao catálogo</span>
      </button>

      {/* Work Overview Split */}
      <section className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
        <div className="md:col-span-4 lg:col-span-3">
          <div className="aspect-[3/4] rounded-2xl overflow-hidden bg-zinc-200 dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 shadow-xl max-w-[280px] mx-auto md:max-w-none">
            <WorkCover
              title={work.title}
              authorName={work.authorName}
              format={work.format}
              coverUrl={work.coverUrl}
            />
          </div>
        </div>

        <div className="md:col-span-8 lg:col-span-9 space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <span className="text-rose-500">{t.formats[work.format]}</span>
              <span aria-hidden="true">·</span>
              <span>{t.status[work.publicationStatus]}</span>
              <span aria-hidden="true">·</span>
              <span>Classificação {work.ageRating}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{chapters.length} capítulos</span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-zinc-900 dark:text-white tracking-tight text-balance">
              {work.title}
            </h1>

            <button
              type="button"
              onClick={() => navigate(`/autor/${work.authorId}`)}
              className="inline-flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300 hover:text-rose-500 transition-colors"
            >
              <UserIcon className="w-4 h-4" />
              <span>Por {work.authorName}</span>
            </button>
          </div>

          <p className="text-sm sm:text-base text-zinc-700 dark:text-zinc-300 leading-relaxed max-w-3xl">
            {work.synopsis}
          </p>

          {/* Clean unboxed genre metadata */}
          <div className="text-xs text-zinc-500 dark:text-zinc-400">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">Gêneros: </span>
            {work.genres.join(' · ')}
          </div>

          {/* Metrics Row */}
          <div className="flex flex-wrap items-center gap-6 py-3 border-y border-zinc-200 dark:border-white/8 text-sm tabular-nums">
            <div>
              <span className="font-semibold text-zinc-900 dark:text-white">
                {work.ratingAvg > 0 ? work.ratingAvg.toFixed(1) : '—'}
              </span>{' '}
              <span className="text-zinc-500 dark:text-zinc-400">
                ({work.ratingCount} avaliações)
              </span>
            </div>
            <div>
              <span className="font-semibold text-zinc-900 dark:text-white">
                {work.viewsCount.toLocaleString('pt-BR')}
              </span>{' '}
              <span className="text-zinc-500 dark:text-zinc-400">leituras</span>
            </div>
            <div>
              <span className="font-semibold text-zinc-900 dark:text-white">
                {work.favoritesCount.toLocaleString('pt-BR')}
              </span>{' '}
              <span className="text-zinc-500 dark:text-zinc-400">favoritos</span>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-3">
            {continueChapter && (
              <button
                type="button"
                onClick={() => navigate(`/ler/${work.id}/${continueChapter.id}`)}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors min-h-[44px]"
              >
                <BookOpen className="w-4 h-4" />
                <span>
                  {lastRead
                    ? `Continuar Cap. ${lastRead.chapterNumber}`
                    : `Ler Capítulo ${firstChapter?.number ?? 1}`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => toggleFavorite(work)}
              className={`inline-flex items-center gap-2 px-4 py-3 rounded-xl border text-sm font-medium transition-colors min-h-[44px] ${
                isFav
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                  : 'bg-zinc-100 dark:bg-[#13151C] border-zinc-200 dark:border-white/10 text-zinc-800 dark:text-zinc-200 hover:border-rose-500/40'
              }`}
            >
              {isFav ? <Heart className="w-4 h-4 fill-rose-500 text-rose-500" /> : <Bookmark className="w-4 h-4" />}
              <span>{isFav ? 'Acompanhando' : 'Favoritar / Acompanhar'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowReportModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-3 rounded-xl text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-rose-500 transition-colors min-h-[44px]"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Denunciar</span>
            </button>
          </div>

          {/* Interactive Star Rating */}
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Avaliar obra:
            </span>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => handleRate(star)}
                  aria-label={`Avaliar com ${star} estrelas`}
                  className="p-1.5 rounded-md hover:bg-zinc-100 dark:hover:bg-white/5 transition-colors"
                >
                  <Star
                    className={`w-5 h-5 ${
                      star <= userRating
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-zinc-400 dark:text-zinc-600'
                    }`}
                  />
                </button>
              ))}
            </div>
            {ratingMessage && <span className="text-xs text-emerald-500">{ratingMessage}</span>}
          </div>
        </div>
      </section>

      {/* Chapters List */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-zinc-200 dark:border-white/8 pb-3">
          <h2 className="font-display text-xl font-bold text-zinc-900 dark:text-white">
            Lista de Capítulos ({chapters.length})
          </h2>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            Modo padrão: {work.format === 'manga' ? 'Mangá Horizontal' : 'Webtoon Vertical'}
          </span>
        </div>

        {loadingChapters ? (
          <div className="py-8 text-sm text-zinc-500">Carregando capítulos...</div>
        ) : chapters.length === 0 ? (
          <div className="py-10 text-center text-sm text-zinc-500 border border-dashed border-zinc-300 dark:border-white/10 rounded-xl">
            Nenhum capítulo publicado nesta obra ainda.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-white/8 rounded-2xl border border-zinc-200 dark:border-white/8 bg-white dark:bg-[#13151C] overflow-hidden">
            {chapters.map((ch) => {
              const isCurrent = lastRead?.chapterId === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => navigate(`/ler/${work.id}/${ch.id}`)}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 hover:bg-zinc-50 dark:hover:bg-white/[0.03] transition-colors text-left min-h-[56px]"
                >
                  <div className="flex items-center gap-4 min-w-0">
                    <span className="font-mono-num text-sm font-semibold text-rose-500 shrink-0 w-14">
                      Cap. {String(ch.number).padStart(2, '0')}
                    </span>
                    <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {ch.title}
                    </span>
                    {isCurrent && (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-500 shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        Lendo (Pág. {lastRead.pageIndex + 1})
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums shrink-0">
                    {ch.contentType === 'pdf' ? 'PDF · ' : ''}
                    {ch.pageCount || ch.pageUrls?.length || 1} págs
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Report Modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className="max-w-md w-full rounded-2xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
              Denunciar "{work.title}"
            </h3>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Motivo</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value as ReportReason)}
                className="w-full px-3 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
              >
                <option value="inappropriate">Conteúdo impróprio ou sem classificação</option>
                <option value="copyright">Violação de direitos autorais</option>
                <option value="spam">Spam ou conteúdo enganoso</option>
                <option value="harassment">Assédio ou discurso de ódio</option>
                <option value="other">Outro motivo</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Detalhes</label>
              <textarea
                rows={3}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                maxLength={LIMITS.reportDetailsMax}
                placeholder="Descreva o problema encontrado..."
                className="w-full px-3 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
                required
              />
            </div>
            {reportFeedback && <p className="text-xs text-rose-400">{reportFeedback}</p>}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="px-4 py-2 rounded-lg text-sm font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-white/5"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold"
              >
                Enviar denúncia
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
