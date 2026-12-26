import { useEffect, useRef, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// High-sharpness limits paired with lossless PNG blobs + windowed unloading
// Keeps small manga text razor-sharp at 200-300% zoom without GPU canvas tile glitches.
const MAX_CANVAS_EDGE = 3600;
const MAX_CANVAS_PIXELS = 8_000_000;
const MIN_SHARP_RENDER_WIDTH = 1440;
const FETCH_TIMEOUT_MS = 30_000;

interface PdfChapterRendererProps {
  pdfUrl: string;
  mode: 'vertical' | 'horizontal';
  currentPage: number;
  zoomScale: number;
  onTotalPagesLoaded: (total: number) => void;
  onVisiblePageChange: (pageIdx: number) => void;
}

function getSafeScale(baseWidth: number, baseHeight: number, targetWidth: number, desiredDpr: number) {
  const cssScale = Math.max(0.1, targetWidth / Math.max(1, baseWidth));
  let renderScale = cssScale * desiredDpr;

  const projectedW = baseWidth * renderScale;
  const projectedH = baseHeight * renderScale;
  if (projectedW > MAX_CANVAS_EDGE) {
    renderScale *= MAX_CANVAS_EDGE / projectedW;
  }
  const adjustedH = baseHeight * renderScale;
  if (adjustedH > MAX_CANVAS_EDGE) {
    renderScale *= MAX_CANVAS_EDGE / adjustedH;
  }
  const pixels = baseWidth * renderScale * (baseHeight * renderScale);
  if (pixels > MAX_CANVAS_PIXELS) {
    renderScale *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
  }

  return {
    cssScale,
    renderScale: Math.max(0.1, renderScale),
  };
}

function isCancellationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name || '';
  return name === 'RenderingCancelledException' || name === 'AbortException';
}

function canvasToImageBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      // Use lossless PNG so tiny manga speech-bubble lettering and black ink stay razor-sharp
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        canvas.toBlob((jpegBlob) => resolve(jpegBlob), 'image/jpeg', 0.96);
      }, 'image/png');
    } catch {
      resolve(null);
    }
  });
}

function PdfSinglePageCanvas({
  pdfDoc,
  pdfUrl,
  pageNumber,
  zoomScale,
  mode,
  eager,
  onVisible,
}: {
  pdfDoc: pdfjsLib.PDFDocumentProxy;
  pdfUrl: string;
  pageNumber: number;
  zoomScale: number;
  mode: 'vertical' | 'horizontal';
  eager: boolean;
  onVisible?: (idx: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  const [inRenderWindow, setInRenderWindow] = useState(eager);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [aspectRatio, setAspectRatio] = useState<number>(0.707); // A4 portrait fallback
  const [renderError, setRenderError] = useState('');
  const [slowWarning, setSlowWarning] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  // Release any active object URL helper
  const revokeImageUrl = () => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  };

  // Windowed lazy loading + offscreen unloading in vertical mode
  // Keeps mobile GPU/RAM bounded even on 80+ page chapters.
  useEffect(() => {
    if (mode !== 'vertical' || !containerRef.current) return;

    const loadObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInRenderWindow(true);
        }
      },
      { rootMargin: '1600px 0px' },
    );

    const unloadObserver = new IntersectionObserver(
      (entries) => {
        if (entries.every((e) => !e.isIntersecting) && !eager) {
          setInRenderWindow(false);
        }
      },
      { rootMargin: '3200px 0px' },
    );

    loadObserver.observe(containerRef.current);
    unloadObserver.observe(containerRef.current);

    return () => {
      loadObserver.disconnect();
      unloadObserver.disconnect();
    };
  }, [mode, eager]);

  // Report visible page in vertical scroll mode
  useEffect(() => {
    if (mode !== 'vertical' || !containerRef.current || !onVisible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.35) {
            onVisible(pageNumber - 1);
          }
        }
      },
      { threshold: [0.35, 0.7] },
    );
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [mode, pageNumber, onVisible]);

  // Render PDF page offscreen, convert to crisp Blob <img>, and free canvas immediately.
  // Avoids stacking live GPU <canvas> surfaces which cause square white tile glitches on Android.
  useEffect(() => {
    if (!inRenderWindow) {
      revokeImageUrl();
      setImageUrl(null);
      return;
    }

    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let scratchCanvas: HTMLCanvasElement | null = null;
    const slowTimer = window.setTimeout(() => {
      if (!cancelled) setSlowWarning(true);
    }, 8000);

    setRenderError('');
    setSlowWarning(false);

    async function renderPage() {
      const container = containerRef.current;
      if (!container) return;

      const page = await pdfDoc.getPage(pageNumber);
      if (cancelled) return;

      const baseViewport = page.getViewport({ scale: 1 });
      if (baseViewport.width > 0 && baseViewport.height > 0) {
        setAspectRatio(baseViewport.width / baseViewport.height);
      }

      const availableWidth = container.clientWidth || Math.min(window.innerWidth - 16, 780);
      const maxWidth =
        mode === 'vertical'
          ? Math.min(availableWidth, 820)
          : Math.min(availableWidth, 780);
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      // Guarantee sharp text on narrow phone screens even when pinch-zoomed up to 300%
      const desiredRenderWidth = Math.max(
        MIN_SHARP_RENDER_WIDTH,
        Math.max(200, maxWidth) * dpr,
      ) * Math.max(1, zoomScale);

      const { renderScale } = getSafeScale(
        baseViewport.width,
        baseViewport.height,
        desiredRenderWidth,
        1,
      );

      const renderViewport = page.getViewport({ scale: renderScale });

      // Render onto a fresh offscreen canvas filled with solid white so transparent PDFs
      // never show dark gaps or compositing artifacts.
      scratchCanvas = document.createElement('canvas');
      scratchCanvas.width = Math.max(1, Math.floor(renderViewport.width));
      scratchCanvas.height = Math.max(1, Math.floor(renderViewport.height));
      const scratchCtx = scratchCanvas.getContext('2d');
      if (scratchCtx) {
        scratchCtx.fillStyle = '#ffffff';
        scratchCtx.fillRect(0, 0, scratchCanvas.width, scratchCanvas.height);
      }

      renderTask = page.render({
        canvas: scratchCanvas,
        viewport: renderViewport,
      });

      await renderTask.promise;
      if (cancelled) return;

      // Convert offscreen canvas to lightweight compressed image blob to avoid live GPU canvas tiling bugs
      const blob = await canvasToImageBlob(scratchCanvas);
      if (cancelled) return;

      let nextUrl: string | null = null;
      if (blob) {
        nextUrl = URL.createObjectURL(blob);
      } else {
        nextUrl = scratchCanvas.toDataURL('image/png');
      }

      // Immediately free offscreen canvas memory
      scratchCanvas.width = 0;
      scratchCanvas.height = 0;
      scratchCanvas = null;

      window.clearTimeout(slowTimer);
      setSlowWarning(false);

      revokeImageUrl();
      if (nextUrl.startsWith('blob:')) {
        blobUrlRef.current = nextUrl;
      }
      setImageUrl(nextUrl);
    }

    renderPage().catch((err) => {
      window.clearTimeout(slowTimer);
      if (cancelled || isCancellationError(err)) return;
      console.error(`Erro ao renderizar página ${pageNumber} do PDF:`, err);
      const detail = err instanceof Error ? err.message : '';
      setRenderError(
        detail
          ? `Falha ao exibir a página ${pageNumber}: ${detail}`
          : `Não foi possível exibir a página ${pageNumber} deste PDF.`,
      );
    });

    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // Ignore cancellation cleanup errors
        }
      }
      if (scratchCanvas) {
        scratchCanvas.width = 0;
        scratchCanvas.height = 0;
        scratchCanvas = null;
      }
    };
  }, [pdfDoc, pageNumber, zoomScale, mode, inRenderWindow, retryCount]);

  // Revoke object URL on unmount
  useEffect(() => {
    return () => {
      revokeImageUrl();
    };
  }, []);

  if (renderError) {
    return (
      <div
        ref={containerRef}
        className="w-full max-w-xl mx-auto my-2 p-6 rounded-xl bg-[#13151C] border border-rose-500/30 text-center space-y-3"
      >
        <p className="text-sm text-rose-400">{renderError}</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              revokeImageUrl();
              setImageUrl(null);
              setRenderError('');
              setRetryCount((c) => c + 1);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold min-h-[38px]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Tentar novamente</span>
          </button>
          <a
            href={pdfUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0B0C10] border border-white/15 hover:border-white/30 text-zinc-200 text-xs font-medium min-h-[38px]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Abrir PDF</span>
          </a>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} data-page-item className="w-full flex flex-col items-center">
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={`Página ${pageNumber}`}
          draggable={false}
          decoding="async"
          className={`block select-none max-w-full h-auto ${
            mode === 'horizontal'
              ? 'max-h-[82vh] w-auto mx-auto object-contain rounded-lg shadow-lg'
              : 'w-full'
          }`}
          style={
            zoomScale !== 1
              ? { width: `${Math.round(zoomScale * 100)}%`, maxWidth: 'none' }
              : undefined
          }
        />
      ) : (
        <div
          className="w-full max-w-3xl bg-[#13151C] flex flex-col items-center justify-center gap-3 px-4 text-center"
          style={{ aspectRatio: String(aspectRatio) }}
        >
          <span className="text-xs text-zinc-500">
            {inRenderWindow
              ? `Carregando página ${pageNumber}...`
              : `Página ${pageNumber}`}
          </span>
          {slowWarning && (
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B0C10] border border-white/15 text-xs text-zinc-200 hover:border-rose-500/40"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Abrir PDF diretamente</span>
            </a>
          )}
        </div>
      )}
    </div>
  );
}

export function PdfChapterRenderer({
  pdfUrl,
  mode,
  currentPage,
  zoomScale,
  onTotalPagesLoaded,
  onVisiblePageChange,
}: PdfChapterRendererProps) {
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    setPdfDoc(null);
    setNumPages(0);
    setErrorMsg('');

    async function loadPdf() {
      const isSameOrigin =
        pdfUrl.startsWith('/') ||
        (typeof window !== 'undefined' &&
          new URL(pdfUrl, window.location.href).origin === window.location.origin);
      const response = await fetch(pdfUrl, {
        credentials: isSameOrigin ? 'same-origin' : 'omit',
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(
          response.status === 404
            ? 'O arquivo PDF deste capítulo não foi encontrado no servidor.'
            : `Falha ao baixar o PDF (erro ${response.status}).`,
        );
      }

      const buffer = await response.arrayBuffer();
      if (!active) return;

      const bytes = new Uint8Array(buffer);
      // Verify %PDF- header to catch HTML SPA fallback responses early
      if (
        bytes.length < 5 ||
        bytes[0] !== 0x25 ||
        bytes[1] !== 0x50 ||
        bytes[2] !== 0x44 ||
        bytes[3] !== 0x46 ||
        bytes[4] !== 0x2d
      ) {
        throw new Error('O arquivo retornado não é um documento PDF válido.');
      }

      loadingTask = pdfjsLib.getDocument({
        data: bytes,
        disableWorkerRendering: true,
        useSystemFonts: true,
      });

      const doc = await loadingTask.promise;
      if (!active) {
        await loadingTask.destroy().catch(() => {});
        return;
      }

      window.clearTimeout(timeoutId);
      setPdfDoc(doc);
      setNumPages(doc.numPages);
      onTotalPagesLoaded(doc.numPages);
    }

    loadPdf().catch((err) => {
      window.clearTimeout(timeoutId);
      if (!active) return;
      console.error('Erro ao carregar PDF do capítulo:', err);
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('O carregamento do PDF demorou demais. Tente novamente ou abra o arquivo diretamente.');
      } else if (err instanceof Error && err.message) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg('Não foi possível carregar o arquivo PDF deste capítulo.');
      }
    });

    return () => {
      active = false;
      window.clearTimeout(timeoutId);
      controller.abort();
      if (loadingTask) {
        loadingTask.destroy().catch(() => {});
      }
    };
  }, [pdfUrl, onTotalPagesLoaded, retryCount]);

  if (errorMsg) {
    return (
      <div className="max-w-lg mx-auto my-12 p-6 rounded-xl bg-[#13151C] border border-rose-500/30 text-center space-y-4">
        <p className="text-sm text-rose-400">{errorMsg}</p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => setRetryCount((c) => c + 1)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold min-h-[40px]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Tentar novamente</span>
          </button>
          <a
            href={pdfUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B0C10] border border-white/15 hover:border-white/30 text-zinc-200 text-xs font-medium min-h-[40px]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Abrir PDF</span>
          </a>
        </div>
      </div>
    );
  }

  if (!pdfDoc) {
    return (
      <div className="py-20 text-center text-sm text-zinc-400">
        Carregando documento PDF em alta qualidade...
      </div>
    );
  }

  if (mode === 'horizontal') {
    const safePageNum = Math.max(1, Math.min(numPages, currentPage + 1));
    return (
      <PdfSinglePageCanvas
        key={`${pdfUrl}_h_${safePageNum}`}
        pdfDoc={pdfDoc}
        pdfUrl={pdfUrl}
        pageNumber={safePageNum}
        zoomScale={zoomScale}
        mode="horizontal"
        eager
      />
    );
  }

  return (
    <div className="space-y-1.5 w-full">
      {Array.from({ length: numPages }, (_, idx) => (
        <PdfSinglePageCanvas
          key={`${pdfUrl}_v_${idx + 1}`}
          pdfDoc={pdfDoc}
          pdfUrl={pdfUrl}
          pageNumber={idx + 1}
          zoomScale={zoomScale}
          mode="vertical"
          eager={idx < 2}
          onVisible={onVisiblePageChange}
        />
      ))}
    </div>
  );
}
