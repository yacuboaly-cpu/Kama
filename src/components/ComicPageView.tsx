import { useState } from 'react';
import { DEMO_COMIC_SCENES } from '../data/demoWorks';

interface ComicPageViewProps {
  pageUrl: string;
  pageNumber: number;
  workTitle: string;
  chapterNumber: number;
  chapterTitle: string;
  mode: 'vertical' | 'horizontal';
}

export function ComicPageView({
  pageUrl,
  pageNumber,
  workTitle,
  chapterNumber,
  chapterTitle,
  mode,
}: ComicPageViewProps) {
  const [imgError, setImgError] = useState(false);

  if (!pageUrl.startsWith('comic://') && !imgError) {
    return (
      <img
        src={pageUrl}
        alt={`${workTitle} — Capítulo ${chapterNumber}, Página ${pageNumber}`}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setImgError(true)}
        className={
          mode === 'vertical'
            ? 'w-full h-auto block select-none'
            : 'max-h-[82vh] w-auto max-w-full mx-auto object-contain rounded-lg select-none'
        }
      />
    );
  }

  // Render authentic structured multi-panel comic spread for demo chapters or fallback
  const scene = DEMO_COMIC_SCENES[pageUrl];
  const palette = scene?.palette || ['#111827', '#1e293b', '#e11d48'];
  const panels = scene?.panels || [
    {
      mood: 'establishing' as const,
      caption: `${workTitle} — Cap. ${chapterNumber}: ${chapterTitle}`,
      sfx: pageNumber === 1 ? 'INÍCIO' : undefined,
    },
    {
      mood: 'dialogue' as const,
      speaker: 'NARRADOR',
      dialogue:
        pageNumber === 4
          ? 'O silêncio antes do próximo passo sempre carrega o peso da escolha.'
          : `Página ${pageNumber} — Os rastros na fronteira revelam que ninguém partiu por acaso.`,
    },
    {
      mood: 'action' as const,
      caption: `Quadro ${pageNumber}.3 · Sequência dramática`,
      sfx: pageNumber % 2 === 0 ? 'SHHHK!' : 'THOOM!',
    },
  ];

  return (
    <div
      className={`w-full bg-[#0E1016] border border-white/10 overflow-hidden select-none ${
        mode === 'vertical' ? 'max-w-2xl mx-auto' : 'max-w-xl mx-auto rounded-lg shadow-2xl'
      }`}
    >
      {/* Top chapter folio strip */}
      <div className="px-5 py-3 border-b border-white/8 flex items-center justify-between text-[11px] font-mono-num text-zinc-400 bg-[#12151E]">
        <span className="truncate">{scene?.subtitle || `${workTitle} · Cap. ${chapterNumber}`}</span>
        <span>Pág. {String(pageNumber).padStart(2, '0')}</span>
      </div>

      {/* Multi-panel comic page */}
      <div className="p-4 sm:p-6 space-y-4 bg-zinc-950">
        {panels.map((panel, idx) => (
          <div
            key={idx}
            className="relative rounded-md border-2 border-zinc-800 overflow-hidden p-5 sm:p-6 flex flex-col justify-between min-h-[190px] sm:min-h-[220px]"
            style={{
              background: `linear-gradient(135deg, ${palette[0]} 0%, ${palette[1]}55 65%, #09090b 100%)`,
            }}
          >
            {/* Dynamic comic speedlines & ink geometry */}
            <svg
              viewBox="0 0 400 180"
              className="absolute inset-0 w-full h-full opacity-25 pointer-events-none"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {panel.mood === 'action' || panel.mood === 'climax' ? (
                <>
                  <line x1="0" y1="180" x2="260" y2="20" stroke={palette[2]} strokeWidth="2" />
                  <line x1="40" y1="180" x2="320" y2="10" stroke="#ffffff" strokeWidth="1" />
                  <line x1="120" y1="180" x2="390" y2="40" stroke={palette[2]} strokeWidth="1.5" />
                  <polygon points="180,30 230,150 150,150" fill={palette[2]} opacity="0.2" />
                </>
              ) : (
                <>
                  <circle cx="330" cy="45" r="36" fill="none" stroke="#ffffff" strokeWidth="0.75" opacity="0.4" />
                  <path d="M0,150 Q140,100 280,145 T400,120 L400,180 L0,180 Z" fill="#000000" opacity="0.35" />
                </>
              )}
            </svg>

            <div className="relative z-10 flex items-start justify-between gap-4">
              {panel.caption ? (
                <div className="bg-zinc-100 text-zinc-950 px-3.5 py-2 text-xs sm:text-sm font-medium border border-zinc-900 shadow-md max-w-md">
                  {panel.caption}
                </div>
              ) : (
                <div />
              )}

              {panel.sfx && (
                <div
                  className="font-display font-extrabold italic text-xl sm:text-2xl tracking-wider drop-shadow"
                  style={{ color: palette[2] }}
                >
                  {panel.sfx}
                </div>
              )}
            </div>

            {panel.dialogue && (
              <div className="relative z-10 mt-6 self-end max-w-md bg-white text-zinc-950 rounded-2xl px-4 py-3 border-2 border-zinc-900 shadow-lg">
                {panel.speaker && (
                  <div className="text-[10px] font-bold tracking-wider text-rose-700 mb-0.5">
                    {panel.speaker}
                  </div>
                )}
                <p className="text-xs sm:text-sm font-medium leading-snug">{panel.dialogue}</p>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
