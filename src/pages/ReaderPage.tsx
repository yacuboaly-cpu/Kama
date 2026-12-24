import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Columns,
  Rows,
  SlidersHorizontal,
  Sun,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { useApp } from '../contexts/AppContext';
import { ComicPageView } from '../components/ComicPageView';
import { PdfChapterRenderer } from '../components/PdfChapterRenderer';
import { ChapterComments } from '../components/ChapterComments';
import { db } from '../lib/firebase';
import { Chapter } from '../types/platform';

export function ReaderPage({ workId, chapterId }: { workId: string; chapterId: string }) {
  const {
    works,
    firestoreWorkIds,
    navigate,
    brightness,
    setBrightness,
    saveReadingProgress,
    history,
    t,
  } = useApp();

  const work = useMemo(() => works.find((w) => w.id === workId) || null, [works, workId]);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [loading, setLoading] = useState(true);

  const [mode, setMode] = useState<'vertical' | 'horizontal'>('vertical');
  const [rtl, setRtl] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [pdfTotalPages, setPdfTotalPages] = useState(0);
  const [zoomScale, setZoomScale] = useState(1);
  const [showControls, setShowControls] = useState(true);
  const [showSettings, setShowSettings] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const viewCountedRef = useRef<string>('');

  useEffect(() => {
    if (!work) return;
    let active = true;

    async function load() {
      setLoading(true);
      if (firestoreWorkIds.has(work!.id)) {
        try {
          const snap = await getDocs(
            query(collection(db, 'works', work!.id, 'chapters'), orderBy('number', 'asc'), limit(200)),
          );
          const list: Chapter[] = [];
          snap.forEach((d) => list.push(d.data() as Chapter));
          if (active) setChapters(list);
        } catch {
          if (active) setChapters([]);
        }
      } else {
        if (active) setChapters([]);
      }
      if (active) setLoading(false);
    }

    load();
    return () => {
      active = false;
    };
  }, [work, firestoreWorkIds]);

  const chapterIndex = useMemo(
    () => chapters.findIndex((c) => c.id === chapterId),
    [chapters, chapterId],
  );
  const chapter = chapterIndex >= 0 ? chapters[chapterIndex] : chapters[0] || null;
  const prevChapter = chapterIndex > 0 ? chapters[chapterIndex - 1] : null;
  const nextChapter = chapterIndex >= 0 && chapterIndex < chapters.length - 1 ? chapters[chapterIndex + 1] : null;

  const isPdf = chapter?.contentType === 'pdf' && Boolean(chapter.pdfUrl);
  const totalPages = isPdf
    ? Math.max(1, pdfTotalPages || chapter?.pageCount || 1)
    : Math.max(1, chapter?.pageUrls?.length || 1);

  useEffect(() => {
    if (!chapter || !work) return;
    setMode(chapter.readingMode);
    setRtl(work.format === 'manga');
    setPdfTotalPages(chapter.pageCount || 0);
    setZoomScale(1);
    const saved = history[work.id];
    const maxIdx = Math.max(0, (chapter.pageCount || chapter.pageUrls?.length || 1) - 1);
    if (saved && saved.chapterId === chapter.id && saved.pageIndex <= maxIdx) {
      setCurrentPage(saved.pageIndex);
    } else {
      setCurrentPage(0);
    }

    const visitKey = `${work.id}:${chapter.id}`;
    if (firestoreWorkIds.has(work.id) && viewCountedRef.current !== visitKey) {
      viewCountedRef.current = visitKey;
      updateDoc(doc(db, 'works', work.id), {
        viewsCount: (work.viewsCount || 0) + 1,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }, [chapter?.id, work?.id]);

  // Auto-save reading progress (debounced)
  useEffect(() => {
    if (!work || !chapter) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveReadingProgress({
        workId: work.id,
        workTitle: work.title,
        workCover: work.coverUrl,
        chapterId: chapter.id,
        chapterNumber: chapter.number,
        chapterTitle: chapter.title,
        pageIndex: currentPage,
        totalPages,
      });
    }, 900);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [work, chapter, currentPage, totalPages, saveReadingProgress]);

  useEffect(() => {
    if (mode !== 'horizontal' || !chapter) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight') {
        setCurrentPage((p) => (rtl ? Math.max(0, p - 1) : Math.min(totalPages - 1, p + 1)));
      } else if (e.key === 'ArrowLeft') {
        setCurrentPage((p) => (rtl ? Math.min(totalPages - 1, p + 1) : Math.max(0, p - 1)));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mode, rtl, chapter, totalPages]);

  const handleVisiblePageChange = useCallback((pageIdx: number) => {
    setCurrentPage(pageIdx);
  }, []);

  if (!work) {
    return (
      <div className="min-h-screen bg-[#07080B] text-white flex flex-col items-center justify-center p-6 gap-4">
        <p>Obra não encontrada.</p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-4 py-2 rounded-lg bg-rose-600 text-sm font-medium"
        >
          Voltar ao início
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#07080B] text-zinc-400 flex items-center justify-center p-6 text-sm">
        Carregando capítulo...
      </div>
    );
  }

  if (!chapter) {
    return (
      <div className="min-h-screen bg-[#07080B] text-zinc-300 flex flex-col items-center justify-center p-6 gap-4 text-center">
        <p className="text-sm">Este capítulo ainda não está disponível.</p>
        <button
          type="button"
          onClick={() => navigate(`/obra/${work.id}`)}
          className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-medium"
        >
          Voltar para a obra
        </button>
      </div>
    );
  }

  const goNextPage = () => {
    if (currentPage < totalPages - 1) {
      setCurrentPage((p) => p + 1);
    } else if (nextChapter) {
      navigate(`/ler/${work.id}/${nextChapter.id}`);
    }
  };

  const goPrevPage = () => {
    if (currentPage > 0) {
      setCurrentPage((p) => p - 1);
    } else if (prevChapter) {
      navigate(`/ler/${work.id}/${prevChapter.id}`);
    }
  };

  const progressPct = Math.min(100, Math.round(((currentPage + 1) / totalPages) * 100));

  return (
    <div className="min-h-screen bg-[#07080B] text-zinc-100 flex flex-col">
      {showControls && (
        <header className="sticky top-0 z-40 bg-[#0B0C10]/95 backdrop-blur-md border-b border-white/10">
          <div className="h-14 px-3 sm:px-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => navigate(`/obra/${work.id}`)}
                className="p-2 rounded-lg hover:bg-white/10 text-zinc-200 transition-colors shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label={t.reader.backToWork}
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <div className="text-xs text-zinc-400 truncate">
                  {work.title} {isPdf ? '· PDF' : ''}
                </div>
                <div className="text-sm font-semibold text-white truncate">
                  Cap. {chapter.number} · {chapter.title}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline text-xs font-mono-num text-zinc-400 px-2">
                Pág. {currentPage + 1}/{totalPages} ({progressPct}%)
              </span>

              <select
                value={chapter.id}
                onChange={(e) => navigate(`/ler/${work.id}/${e.target.value}`)}
                aria-label="Selecionar capítulo"
                className="hidden md:block px-2.5 py-1.5 rounded-lg bg-[#13151C] border border-white/10 text-xs text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
              >
                {chapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    Cap. {c.number} — {c.title}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setMode((m) => (m === 'vertical' ? 'horizontal' : 'vertical'))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#13151C] border border-white/10 hover:border-rose-500/50 text-xs font-medium transition-colors min-h-[38px]"
                title="Alternar modo de leitura"
              >
                {mode === 'vertical' ? (
                  <>
                    <Rows className="w-3.5 h-3.5 text-rose-500" />
                    <span className="hidden lg:inline">{t.reader.verticalMode}</span>
                  </>
                ) : (
                  <>
                    <Columns className="w-3.5 h-3.5 text-rose-500" />
                    <span className="hidden lg:inline">{t.reader.horizontalMode}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowSettings((s) => !s)}
                className={`p-2 rounded-lg border transition-colors min-h-[38px] min-w-[38px] flex items-center justify-center ${
                  showSettings
                    ? 'bg-rose-600 border-rose-500 text-white'
                    : 'bg-[#13151C] border-white/10 text-zinc-300 hover:text-white'
                }`}
                aria-label="Ajustes de leitura"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Reading Progress Indicator */}
          <div className="h-0.5 w-full bg-white/5">
            <div
              className="h-full bg-rose-500 transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </header>
      )}

      {/* Brightness, Zoom & Direction Drawer */}
      {showSettings && showControls && (
        <div className="sticky top-14 z-30 bg-[#13151C]/95 backdrop-blur-md border-b border-white/10 px-4 sm:px-6 py-3">
          <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 flex-1 min-w-[200px]">
              <Sun className="w-4 h-4 text-amber-400 shrink-0" />
              <label htmlFor="brightness-slider" className="text-xs font-medium text-zinc-300 shrink-0">
                {t.reader.brightness}: <span className="font-mono-num">{brightness}%</span>
              </label>
              <input
                id="brightness-slider"
                type="range"
                min={40}
                max={120}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="w-full accent-rose-600 cursor-pointer"
              />
            </div>

            {isPdf && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoomScale((z) => Math.max(0.75, Number((z - 0.15).toFixed(2))))}
                  className="p-2 rounded-lg bg-[#0B0C10] border border-white/10 hover:border-rose-500/40"
                  aria-label="Reduzir zoom"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-mono-num px-2 text-zinc-300">
                  {Math.round(zoomScale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomScale((z) => Math.min(1.75, Number((z + 0.15).toFixed(2))))}
                  className="p-2 rounded-lg bg-[#0B0C10] border border-white/10 hover:border-rose-500/40"
                  aria-label="Aumentar zoom"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {mode === 'horizontal' && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRtl((r) => !r)}
                  className="px-3 py-1.5 rounded-lg bg-[#0B0C10] border border-white/10 text-xs font-medium hover:border-rose-500/40"
                >
                  {rtl ? 'Mangá (Dir → Esq)' : 'Ocidental (Esq → Dir)'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reading Canvas */}
      <main
        className="flex-1 w-full"
        style={{ filter: `brightness(${brightness}%)` }}
        onClick={(e) => {
          if (mode === 'vertical' && !(e.target as HTMLElement).closest('button, a, select, input')) {
            setShowControls((s) => !s);
          }
        }}
      >
        {isPdf && chapter.pdfUrl ? (
          <div
            className={
              mode === 'vertical'
                ? 'max-w-3xl mx-auto py-4 px-2 sm:px-4'
                : 'relative max-w-4xl mx-auto px-2 sm:px-6 py-4 flex flex-col items-center justify-center min-h-[82vh]'
            }
          >
            <div className={mode === 'horizontal' ? 'relative w-full flex items-center justify-center' : 'w-full'}>
              {mode === 'horizontal' && (
                <button
                  type="button"
                  onClick={rtl ? goNextPage : goPrevPage}
                  aria-label={rtl ? 'Próxima página' : 'Página anterior'}
                  className="absolute left-0 top-0 bottom-0 w-1/4 z-20 cursor-pointer flex items-center justify-start pl-2 opacity-0 hover:opacity-100 transition-opacity"
                >
                  <span className="p-2 rounded-full bg-black/60 text-white">
                    <ChevronLeft className="w-6 h-6" />
                  </span>
                </button>
              )}

              <PdfChapterRenderer
                pdfUrl={chapter.pdfUrl}
                mode={mode}
                currentPage={currentPage}
                zoomScale={zoomScale}
                onTotalPagesLoaded={setPdfTotalPages}
                onVisiblePageChange={handleVisiblePageChange}
              />

              {mode === 'horizontal' && (
                <button
                  type="button"
                  onClick={rtl ? goPrevPage : goNextPage}
                  aria-label={rtl ? 'Página anterior' : 'Próxima página'}
                  className="absolute right-0 top-0 bottom-0 w-1/4 z-20 cursor-pointer flex items-center justify-end pr-2 opacity-0 hover:opacity-100 transition-opacity"
                >
                  <span className="p-2 rounded-full bg-black/60 text-white">
                    <ChevronRight className="w-6 h-6" />
                  </span>
                </button>
              )}
            </div>

            {mode === 'horizontal' && (
              <div className="mt-4 flex items-center gap-3 text-xs text-zinc-400">
                <button
                  type="button"
                  onClick={goPrevPage}
                  disabled={currentPage === 0 && !prevChapter}
                  className="px-3.5 py-2 rounded-lg bg-[#13151C] border border-white/10 disabled:opacity-40 min-h-[40px]"
                >
                  Anterior
                </button>
                <span className="font-mono-num">
                  Página {currentPage + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={goNextPage}
                  disabled={currentPage === totalPages - 1 && !nextChapter}
                  className="px-3.5 py-2 rounded-lg bg-[#13151C] border border-white/10 disabled:opacity-40 min-h-[40px]"
                >
                  Próxima
                </button>
              </div>
            )}
          </div>
        ) : mode === 'vertical' ? (
          <div className="max-w-3xl mx-auto py-4 space-y-1">
            {chapter.pageUrls.map((url, idx) => (
              <div
                key={idx}
                onMouseEnter={() => setCurrentPage(idx)}
                onTouchStart={() => setCurrentPage(idx)}
              >
                <ComicPageView
                  pageUrl={url}
                  pageNumber={idx + 1}
                  workTitle={work.title}
                  chapterNumber={chapter.number}
                  chapterTitle={chapter.title}
                  mode="vertical"
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="relative max-w-4xl mx-auto px-2 sm:px-6 py-4 flex flex-col items-center justify-center min-h-[82vh]">
            <div className="relative w-full flex items-center justify-center">
              <button
                type="button"
                onClick={rtl ? goNextPage : goPrevPage}
                aria-label={rtl ? 'Próxima página' : 'Página anterior'}
                className="absolute left-0 top-0 bottom-0 w-1/4 z-20 cursor-pointer flex items-center justify-start pl-2 opacity-0 hover:opacity-100 transition-opacity"
              >
                <span className="p-2 rounded-full bg-black/60 text-white">
                  <ChevronLeft className="w-6 h-6" />
                </span>
              </button>

              <ComicPageView
                pageUrl={chapter.pageUrls[currentPage] || chapter.pageUrls[0]}
                pageNumber={currentPage + 1}
                workTitle={work.title}
                chapterNumber={chapter.number}
                chapterTitle={chapter.title}
                mode="horizontal"
              />

              <button
                type="button"
                onClick={rtl ? goPrevPage : goNextPage}
                aria-label={rtl ? 'Página anterior' : 'Próxima página'}
                className="absolute right-0 top-0 bottom-0 w-1/4 z-20 cursor-pointer flex items-center justify-end pr-2 opacity-0 hover:opacity-100 transition-opacity"
              >
                <span className="p-2 rounded-full bg-black/60 text-white">
                  <ChevronRight className="w-6 h-6" />
                </span>
              </button>
            </div>

            <div className="mt-4 flex items-center gap-3 text-xs text-zinc-400">
              <button
                type="button"
                onClick={goPrevPage}
                disabled={currentPage === 0 && !prevChapter}
                className="px-3.5 py-2 rounded-lg bg-[#13151C] border border-white/10 disabled:opacity-40 min-h-[40px]"
              >
                Anterior
              </button>
              <span className="font-mono-num">
                Página {currentPage + 1} / {totalPages}
              </span>
              <button
                type="button"
                onClick={goNextPage}
                disabled={currentPage === totalPages - 1 && !nextChapter}
                className="px-3.5 py-2 rounded-lg bg-[#13151C] border border-white/10 disabled:opacity-40 min-h-[40px]"
              >
                Próxima
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Chapter End Navigation */}
      <div className="max-w-3xl w-full mx-auto px-4 py-6 flex items-center justify-between gap-4">
        {prevChapter ? (
          <button
            type="button"
            onClick={() => navigate(`/ler/${work.id}/${prevChapter.id}`)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#13151C] hover:bg-[#1C1F2A] border border-white/10 text-sm font-medium transition-colors min-h-[44px]"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{t.reader.prevChapter}</span>
          </button>
        ) : (
          <div />
        )}

        {nextChapter ? (
          <button
            type="button"
            onClick={() => navigate(`/ler/${work.id}/${nextChapter.id}`)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors min-h-[44px]"
          >
            <span>{t.reader.nextChapter}</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigate(`/obra/${work.id}`)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#13151C] hover:bg-[#1C1F2A] border border-white/10 text-sm font-medium transition-colors min-h-[44px]"
          >
            <span>{t.reader.backToWork}</span>
          </button>
        )}
      </div>

      <ChapterComments workId={work.id} chapterId={chapter.id} />
    </div>
  );
}
