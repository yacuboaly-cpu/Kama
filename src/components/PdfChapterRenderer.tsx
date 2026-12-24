import { useEffect, useRef, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_CANVAS_EDGE = 4096;
const MAX_CANVAS_PIXELS = 12_000_000;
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [shouldRender, setShouldRender] = useState(eager);
  const [rendered, setRendered] = useState(false);
  const [renderError, setRenderError] = useState('');
  const [slowWarning, setSlowWarning] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  // Lazy-activate pages in vertical mode to keep mobile memory low
  useEffect(() => {
    if (eager || shouldRender || !containerRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShouldRender(true);
          observer.disconnect();
        }
      },
      { rootMargin: '900px 0px' },
    );
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [eager, shouldRender]);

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

  useEffect(() => {
    if (!shouldRender) return;

    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let scratchCanvas: HTMLCanvasElement | null = null;
    const slowTimer = window.setTimeout(() => {
      if (!cancelled) setSlowWarning(true);
    }, 8000);

    setRenderError('');
    setSlowWarning(false);

    async function renderPage() {
      const targetCanvas = canvasRef.current;
      const container = containerRef.current;
      if (!targetCanvas || !container) return;

      const page = await pdfDoc.getPage(pageNumber);
      if (cancelled) return;

      const baseViewport = page.getViewport({ scale: 1 });
      const availableWidth = container.clientWidth || Math.min(window.innerWidth - 24, 760);
      const maxWidth =
        mode === 'vertical'
          ? Math.min(availableWidth, 820)
          : Math.min(availableWidth, 740);
      const targetWidth = Math.max(200, maxWidth) * zoomScale;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const { cssScale, renderScale } = getSafeScale(
        baseViewport.width,
        baseViewport.height,
        targetWidth,
        dpr,
      );

      const viewport = page.getViewport({ scale: cssScale });
      const renderViewport = page.getViewport({ scale: renderScale });

      // Render onto a fresh offscreen canvas so pdfjs-dist v6 never collides
      // with an existing Canvas2D context or a previously cancelling render task.
      scratchCanvas = document.createElement('canvas');
      scratchCanvas.width = Math.max(1, Math.floor(renderViewport.width));
      scratchCanvas.height = Math.max(1, Math.floor(renderViewport.height));

      renderTask = page.render({
        canvas: scratchCanvas,
        viewport: renderViewport,
      });

      await renderTask.promise;
      if (cancelled) return;

      const visibleCanvas = canvasRef.current;
      if (!visibleCanvas) return;

      visibleCanvas.width = scratchCanvas.width;
      visibleCanvas.height = scratchCanvas.height;
      visibleCanvas.style.width = `${Math.floor(viewport.width)}px`;
      visibleCanvas.style.height = `${Math.floor(viewport.height)}px`;

      const visibleCtx = visibleCanvas.getContext('2d');
      if (!visibleCtx) {
        throw new Error('Não foi possível inicializar o canvas de leitura.');
      }
      visibleCtx.drawImage(scratchCanvas, 0, 0);

      // Release temporary buffer immediately
      scratchCanvas.width = 0;
      scratchCanvas.height = 0;
      scratchCanvas = null;

      window.clearTimeout(slowTimer);
      setSlowWarning(false);
      setRendered(true);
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
  }, [pdfDoc, pageNumber, zoomScale, mode, shouldRender, retryCount]);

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
              setRendered(false);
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
    <div ref={containerRef} className="w-full flex flex-col items-center">
      <div className="relative flex justify-center w-full">
        {!rendered && (
          <div className="w-full max-w-xl h-96 bg-[#13151C] animate-pulse rounded flex flex-col items-center justify-center gap-3 px-4 text-center">
            <span className="text-xs text-zinc-400">
              {shouldRender
                ? `Renderizando página ${pageNumber}...`
                : `Página ${pageNumber} aguardando rolagem...`}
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
        <canvas
          ref={canvasRef}
          className={`block bg-white shadow-lg max-w-full h-auto ${mode === 'horizontal' ? 'rounded-lg' : ''} ${
            rendered ? 'opacity-100' : 'opacity-0 absolute pointer-events-none'
          }`}
        />
      </div>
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
