import { useState } from 'react';
import { BookOpen, Star } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { Work } from '../types/platform';

interface WorkCoverProps {
  title: string;
  authorName: string;
  format: Work['format'];
  coverUrl?: string;
  className?: string;
}

export function WorkCover({ title, authorName, format, coverUrl, className = '' }: WorkCoverProps) {
  const [failed, setFailed] = useState(false);

  if (coverUrl && !failed) {
    return (
      <img
        src={coverUrl}
        alt={`Capa de ${title}`}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  // Intentional typographic SVG/CSS editorial cover for works without raster art
  return (
    <div
      className={`w-full h-full bg-gradient-to-br from-[#171923] via-[#12141D] to-[#23141C] p-4 flex flex-col justify-between relative overflow-hidden ${className}`}
    >
      <svg
        viewBox="0 0 240 320"
        className="absolute inset-0 w-full h-full opacity-25 pointer-events-none"
        aria-hidden="true"
      >
        <circle cx="190" cy="70" r="64" fill="none" stroke="#f43f5e" strokeWidth="1" />
        <line x1="0" y1="240" x2="240" y2="120" stroke="#e4e4e7" strokeWidth="0.75" />
        <line x1="20" y1="0" x2="20" y2="320" stroke="#e4e4e7" strokeWidth="0.5" strokeDasharray="4 4" />
      </svg>
      <div className="relative z-10 flex items-center justify-between text-[11px] font-mono-num text-zinc-400">
        <span>{format.toUpperCase()}</span>
        <BookOpen className="w-3.5 h-3.5 text-rose-500" />
      </div>
      <div className="relative z-10 space-y-1.5">
        <div className="font-display text-base font-bold text-white leading-tight line-clamp-3">
          {title}
        </div>
        <div className="text-xs text-zinc-400 truncate">{authorName}</div>
      </div>
    </div>
  );
}

export function WorkCard({ work, compact = false }: { work: Work; compact?: boolean }) {
  const { navigate, t } = useApp();

  const formatLabel = t.formats[work.format];

  return (
    <button
      type="button"
      onClick={() => navigate(`/obra/${work.id}`)}
      className="group text-left flex flex-col w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded-xl"
    >
      <div className="relative w-full aspect-[3/4] rounded-xl overflow-hidden bg-zinc-200 dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 transition-transform duration-200 group-hover:-translate-y-1">
        <WorkCover
          title={work.title}
          authorName={work.authorName}
          format={work.format}
          coverUrl={work.coverUrl}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200" />
      </div>

      <div className="pt-2.5 space-y-1 w-full">
        <h3 className="font-display text-sm sm:text-[15px] font-semibold text-zinc-900 dark:text-zinc-100 line-clamp-1 group-hover:text-rose-500 transition-colors">
          {work.title}
        </h3>

        {!compact && (
          <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">{work.authorName}</p>
        )}

        <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
          <span>{formatLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{work.genres[0] || 'Série'}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-0.5 text-zinc-700 dark:text-zinc-200 font-medium">
            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
            {work.ratingAvg > 0 ? work.ratingAvg.toFixed(1) : 'Novo'}
          </span>
        </div>
      </div>
    </button>
  );
}
