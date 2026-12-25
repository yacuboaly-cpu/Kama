import { useEffect, useMemo, useState } from 'react';
import { Filter, Search, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { WorkCard } from '../components/WorkCard';
import { applyPageSeo } from '../lib/seo';
import { searchWorks } from '../lib/search';
import { PublicationStatus, WorkFormat } from '../types/platform';

type SortKey = 'populares' | 'avaliados' | 'recentes' | 'atualizados';

export function CatalogPage() {
  const { works, categories, t } = useApp();

  const initialParams = new URLSearchParams(window.location.search);
  const [queryText, setQueryText] = useState(initialParams.get('q') || '');
  const [selectedFormat, setSelectedFormat] = useState<WorkFormat | 'all'>('all');
  const [selectedGenre, setSelectedGenre] = useState<string>(initialParams.get('genero') || 'all');
  const [selectedStatus, setSelectedStatus] = useState<PublicationStatus | 'all'>('all');
  const [sortBy, setSortBy] = useState<SortKey>(
    (initialParams.get('ordenar') as SortKey) || 'populares',
  );

  useEffect(() => {
    const genreLabel = selectedGenre !== 'all' ? `${selectedGenre} — ` : '';
    applyPageSeo({
      title: `${genreLabel}Catálogo de Obras | Koma`,
      description:
        selectedGenre !== 'all'
          ? `Explore mangás, manhwas, manhuas e webtoons de ${selectedGenre} publicados na plataforma Koma.`
          : 'Explore o catálogo completo de mangás, manhwas, manhuas e webtoons independentes na Koma.',
      canonicalPath: '/catalogo',
    });
  }, [selectedGenre]);

  const searchResult = useMemo(() => {
    const base = works
      .filter((w) => w.moderationStatus === 'approved')
      .filter((w) => {
        if (selectedFormat !== 'all' && w.format !== selectedFormat) return false;
        if (selectedGenre !== 'all' && !w.genres.includes(selectedGenre)) return false;
        if (selectedStatus !== 'all' && w.publicationStatus !== selectedStatus) return false;
        return true;
      });

    const trimmedQuery = queryText.trim();
    if (!trimmedQuery) {
      const sorted = [...base].sort((a, b) => {
        if (sortBy === 'populares') return (b.viewsCount || 0) - (a.viewsCount || 0);
        if (sortBy === 'avaliados') return (b.ratingAvg || 0) - (a.ratingAvg || 0);
        if (sortBy === 'recentes') return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
        return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
      });
      return {
        works: sorted,
        isFuzzyFallback: false,
        bestSuggestionTitle: null as string | null,
      };
    }

    const res = searchWorks(base, trimmedQuery);
    const sorted = [...res.matches].sort((a, b) => {
      if (Math.abs(b.score - a.score) > 0.01) return b.score - a.score;
      if (sortBy === 'populares') return (b.work.viewsCount || 0) - (a.work.viewsCount || 0);
      if (sortBy === 'avaliados') return (b.work.ratingAvg || 0) - (a.work.ratingAvg || 0);
      if (sortBy === 'recentes') {
        return String(b.work.createdAt || '').localeCompare(String(a.work.createdAt || ''));
      }
      return String(b.work.updatedAt || '').localeCompare(String(a.work.updatedAt || ''));
    });

    return {
      works: sorted.map((m) => m.work),
      isFuzzyFallback: res.isFuzzyFallback,
      bestSuggestionTitle: res.bestSuggestionTitle,
    };
  }, [works, queryText, selectedFormat, selectedGenre, selectedStatus, sortBy]);

  const filtered = searchResult.works;

  const clearFilters = () => {
    setQueryText('');
    setSelectedFormat('all');
    setSelectedGenre('all');
    setSelectedStatus('all');
    setSortBy('populares');
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="space-y-2">
        <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-zinc-900 dark:text-white">
          Catálogo de Obras
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Explore mangás, manhwas, manhuas e webtoons de criadores independentes.
        </p>
      </div>

      {/* Filters Toolbar */}
      <section className="p-4 sm:p-5 rounded-2xl bg-zinc-50 dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Buscar título, autor ou tema..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-white dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={selectedGenre}
              onChange={(e) => setSelectedGenre(e.target.value)}
              aria-label="Filtrar por gênero"
              className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
            >
              <option value="all">Todos os gêneros</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.name}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value as PublicationStatus | 'all')}
              aria-label="Filtrar por status"
              className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
            >
              <option value="all">Qualquer estado</option>
              <option value="ongoing">{t.status.ongoing}</option>
              <option value="completed">{t.status.completed}</option>
              <option value="hiatus">{t.status.hiatus}</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Ordenar obras"
              className="w-full px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
            >
              <option value="populares">Mais populares</option>
              <option value="avaliados">Melhor avaliados</option>
              <option value="recentes">Mais recentes</option>
              <option value="atualizados">Recém-atualizados</option>
            </select>
          </div>
        </div>

        {/* Interactive Format Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Formato">
            {(['all', 'manga', 'manhwa', 'manhua', 'webtoon'] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setSelectedFormat(fmt)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                  selectedFormat === fmt
                    ? 'bg-rose-600 text-white'
                    : 'bg-white dark:bg-[#0B0C10] text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-white/8 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                {t.formats[fmt]}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Filter className="w-3.5 h-3.5" />
              {filtered.length} {filtered.length === 1 ? 'obra' : 'obras'}
            </span>
            {(queryText || selectedFormat !== 'all' || selectedGenre !== 'all' || selectedStatus !== 'all') && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex items-center gap-1 text-rose-500 hover:text-rose-400 font-medium"
              >
                <X className="w-3.5 h-3.5" />
                Limpar filtros
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Closest Match Banner for Typos */}
      {searchResult.isFuzzyFallback && queryText.trim() && (
        <div className="px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 flex flex-wrap items-center gap-1.5">
          <span>
            Não encontramos exatamente <strong>&ldquo;{queryText.trim()}&rdquo;</strong> — mostrando os nomes mais próximos.
          </span>
          {searchResult.bestSuggestionTitle && (
            <button
              type="button"
              onClick={() => setQueryText(searchResult.bestSuggestionTitle!)}
              className="font-semibold text-rose-500 hover:text-rose-400 underline underline-offset-2"
            >
              Você quis dizer &ldquo;{searchResult.bestSuggestionTitle}&rdquo;?
            </button>
          )}
        </div>
      )}

      {/* Closest Match Banner for Typos */}
      {searchResult.isFuzzyFallback && queryText.trim() && (
        <div className="px-4 py-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs sm:text-sm text-zinc-700 dark:text-zinc-200 flex flex-wrap items-center gap-1.5">
          <span>
            Não encontramos exatamente <strong>&ldquo;{queryText.trim()}&rdquo;</strong> — mostrando os nomes mais próximos.
          </span>
          {searchResult.bestSuggestionTitle && (
            <button
              type="button"
              onClick={() => setQueryText(searchResult.bestSuggestionTitle!)}
              className="font-semibold text-rose-500 hover:text-rose-400 underline underline-offset-2"
            >
              Você quis dizer &ldquo;{searchResult.bestSuggestionTitle}&rdquo;?
            </button>
          )}
        </div>
      )}

      {/* Catalog Grid */}
      {filtered.length === 0 ? (
        <div className="py-16 text-center space-y-3 rounded-2xl border border-dashed border-zinc-300 dark:border-white/10 px-6">
          <p className="text-base font-medium text-zinc-700 dark:text-zinc-300">
            {queryText || selectedFormat !== 'all' || selectedGenre !== 'all' || selectedStatus !== 'all'
              ? 'Nenhuma obra encontrada com esses filtros.'
              : 'Nenhuma obra publicada no catálogo ainda.'}
          </p>
          {(queryText || selectedFormat !== 'all' || selectedGenre !== 'all' || selectedStatus !== 'all') && (
            <button
              type="button"
              onClick={clearFilters}
              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium transition-colors"
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 sm:gap-5">
          {filtered.map((work) => (
            <WorkCard key={work.id} work={work} />
          ))}
        </div>
      )}
    </main>
  );
}
