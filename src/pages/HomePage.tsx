import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, Flame, Search, Sparkles, Star } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { WorkCard } from '../components/WorkCard';
import { applyPageSeo, DEFAULT_SEO } from '../lib/seo';
import { searchWorks } from '../lib/search';

export function HomePage() {
  const { works, categories, history, navigate, t } = useApp();
  const [searchTerm, setSearchTerm] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [heroIndex, setHeroIndex] = useState(0);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const origin = window.location.origin;
    applyPageSeo({
      title: DEFAULT_SEO.title,
      description: DEFAULT_SEO.description,
      canonicalPath: '/',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: 'Koma',
        url: origin,
        inLanguage: 'pt-BR',
        description: DEFAULT_SEO.description,
        potentialAction: {
          '@type': 'SearchAction',
          target: `${origin}/catalogo?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
    });
  }, []);

  const approvedWorks = useMemo(
    () => works.filter((w) => w.moderationStatus === 'approved'),
    [works],
  );

  const featuredWorks = useMemo(() => {
    const feat = approvedWorks.filter((w) => w.featured);
    return feat.length > 0 ? feat : approvedWorks.slice(0, 3);
  }, [approvedWorks]);

  const activeHero = featuredWorks[heroIndex % Math.max(1, featuredWorks.length)] || approvedWorks[0];

  const recentReleases = useMemo(
    () =>
      [...approvedWorks]
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 6),
    [approvedWorks],
  );

  const popularWorks = useMemo(
    () =>
      [...approvedWorks]
        .sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0))
        .slice(0, 6),
    [approvedWorks],
  );

  const topRatedWorks = useMemo(
    () =>
      [...approvedWorks]
        .sort((a, b) => (b.ratingAvg || 0) - (a.ratingAvg || 0))
        .slice(0, 6),
    [approvedWorks],
  );

  const recentUpdates = useMemo(
    () =>
      [...approvedWorks]
        .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
        .slice(0, 6),
    [approvedWorks],
  );

  const recommendedWorks = useMemo(() => {
    const historyIds = Object.keys(history);
    if (historyIds.length === 0) {
      return approvedWorks.slice(0, 6);
    }
    const readGenres = new Set<string>();
    historyIds.forEach((id) => {
      const w = approvedWorks.find((item) => item.id === id);
      w?.genres.forEach((g) => readGenres.add(g));
    });
    const scored = approvedWorks
      .map((w) => ({
        work: w,
        score: w.genres.reduce((acc, g) => acc + (readGenres.has(g) ? 2 : 0), 0) + (w.ratingAvg || 0),
      }))
      .sort((a, b) => b.score - a.score)
      .map((s) => s.work);
    return scored.slice(0, 6);
  }, [approvedWorks, history]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSearchOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const liveSearch = useMemo(() => {
    if (!searchTerm.trim()) return null;
    return searchWorks(approvedWorks, searchTerm);
  }, [approvedWorks, searchTerm]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    setSearchOpen(false);
    navigate(q ? `/catalogo?q=${encodeURIComponent(q)}` : '/catalogo');
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 space-y-14">
      {/* Hero Banner Carousel */}
      {activeHero && (
        <section aria-label="Obras em destaque" className="relative rounded-2xl overflow-hidden bg-[#13151C] border border-zinc-200 dark:border-white/8">
          <div className="relative min-h-[380px] sm:min-h-[440px] lg:min-h-[480px] flex items-end">
            <img
              src={activeHero.bannerUrl || activeHero.coverUrl || '/src/assets/images/hero_featured_banner_1797483039486.jpg'}
              alt={activeHero.title}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/65 to-[#0B0C10]/20" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0B0C10]/90 via-[#0B0C10]/45 to-transparent" />

            <div className="relative z-10 w-full p-6 sm:p-10 lg:p-12 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="max-w-2xl space-y-4">
                <div className="flex items-center gap-2 text-xs font-medium text-rose-400">
                  <span>{t.home.heroKicker}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-zinc-300">{t.formats[activeHero.format]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-zinc-300">{activeHero.genres.slice(0, 2).join(' / ')}</span>
                </div>

                <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight text-balance">
                  {activeHero.title}
                </h1>

                <p className="text-sm sm:text-base text-zinc-300 leading-relaxed line-clamp-3 max-w-xl">
                  {activeHero.synopsis}
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => navigate(`/obra/${activeHero.id}`)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors min-h-[44px]"
                  >
                    <BookOpen className="w-4 h-4" />
                    <span>{t.home.readNow}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate(`/obra/${activeHero.id}`)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-sm font-medium backdrop-blur-sm transition-colors min-h-[44px]"
                  >
                    <span>{t.home.viewDetails}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Hero Carousel Controls */}
              {featuredWorks.length > 1 && (
                <div className="flex items-center gap-2 self-start lg:self-end">
                  <button
                    type="button"
                    onClick={() =>
                      setHeroIndex((i) => (i - 1 + featuredWorks.length) % featuredWorks.length)
                    }
                    className="w-10 h-10 rounded-lg bg-black/50 hover:bg-black/75 text-white border border-white/15 flex items-center justify-center transition-colors"
                    aria-label="Destaque anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-mono-num text-zinc-300 px-2">
                    {(heroIndex % featuredWorks.length) + 1} / {featuredWorks.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setHeroIndex((i) => (i + 1) % featuredWorks.length)}
                    className="w-10 h-10 rounded-lg bg-black/50 hover:bg-black/75 text-white border border-white/15 flex items-center justify-center transition-colors"
                    aria-label="Próximo destaque"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Search & Genre Discovery Bar */}
      <section aria-label="Pesquisa e categorias" className="space-y-5">
        <div ref={searchBoxRef} className="relative max-w-2xl">
          <form onSubmit={handleSearchSubmit} className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchTerm}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setSearchOpen(true);
              }}
              placeholder={t.home.searchPlaceholder}
              autoComplete="off"
              className="w-full pl-11 pr-28 py-3 rounded-xl bg-zinc-100 dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 text-sm text-zinc-900 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-rose-500 min-h-[48px]"
            />
            <button
              type="submit"
              className="absolute right-1.5 top-1.5 bottom-1.5 px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors"
            >
              Buscar
            </button>
          </form>

          {searchOpen && liveSearch && (
            <div
              role="listbox"
              aria-label="Sugestões de pesquisa"
              className="absolute left-0 right-0 top-full mt-2 z-30 rounded-xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/12 shadow-xl overflow-hidden"
            >
              {liveSearch.matches.length === 0 ? (
                <div className="px-4 py-5 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Nenhuma obra parecida com &ldquo;{searchTerm.trim()}&rdquo;.
                </div>
              ) : (
                <>
                  {liveSearch.isFuzzyFallback && (
                    <div className="px-4 py-2 bg-rose-500/10 border-b border-zinc-200 dark:border-white/8 text-[11px] font-medium text-rose-500 dark:text-rose-400">
                      Resultados mais próximos para &ldquo;{searchTerm.trim()}&rdquo;
                    </div>
                  )}
                  <ul className="divide-y divide-zinc-100 dark:divide-white/6">
                    {liveSearch.matches.slice(0, 5).map(({ work }) => (
                      <li key={work.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate(`/obra/${work.id}`);
                          }}
                          className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-zinc-100 dark:hover:bg-white/5 transition-colors"
                        >
                          <img
                            src={work.coverUrl}
                            alt={work.title}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-9 h-12 rounded-md object-cover bg-zinc-200 dark:bg-[#0B0C10] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                              {work.title}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                              {work.authorName} · {t.formats[work.format]}
                            </div>
                          </div>
                          <ArrowRight className="w-4 h-4 text-zinc-400 shrink-0" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => {
                      const q = searchTerm.trim();
                      setSearchOpen(false);
                      navigate(`/catalogo?q=${encodeURIComponent(q)}`);
                    }}
                    className="w-full px-4 py-2.5 bg-zinc-50 dark:bg-[#0E1016] hover:bg-zinc-100 dark:hover:bg-white/5 text-xs font-semibold text-rose-500 flex items-center justify-center gap-1.5 border-t border-zinc-200 dark:border-white/8 transition-colors"
                  >
                    <span>Ver todos os resultados para &ldquo;{searchTerm.trim()}&rdquo;</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          <h2 className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            {t.home.categoriesTitle}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => navigate(`/catalogo?genero=${encodeURIComponent(cat.name)}`)}
                className="px-3.5 py-2 rounded-lg bg-zinc-100 dark:bg-[#13151C] hover:bg-zinc-200 dark:hover:bg-[#1D202B] border border-zinc-200 dark:border-white/8 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors whitespace-nowrap shrink-0 min-h-[38px]"
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>
      </section>

      {approvedWorks.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-zinc-300 dark:border-white/12 bg-zinc-50/50 dark:bg-[#13151C]/60 px-6 py-16 text-center space-y-4">
          <BookOpen className="w-10 h-10 text-rose-500 mx-auto" />
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white">
              Nenhuma obra publicada ainda
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              O catálogo está vazio e pronto para receber histórias reais. Publique sua primeira obra em imagens ou PDF pelo Estúdio de Autor.
            </p>
          </div>
          <div className="pt-1 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/autores')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors min-h-[44px]"
            >
              <span>Publicar primeira obra</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      ) : (
        <>
          {/* Popular Works */}
          {popularWorks.length > 0 && (
            <SectionGrid
              title={t.home.popularTitle}
              icon={<Flame className="w-4 h-4 text-rose-500" />}
              onViewAll={() => navigate('/catalogo?ordenar=populares')}
              viewAllLabel={t.home.viewAll}
            >
              {popularWorks.map((w) => (
                <WorkCard key={w.id} work={w} />
              ))}
            </SectionGrid>
          )}

          {/* Recent Updates (Compact list + cover) */}
          {recentUpdates.length > 0 && (
            <section className="space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white">
                  {t.home.recentUpdatesTitle}
                </h2>
                <button
                  type="button"
                  onClick={() => navigate('/catalogo?ordenar=atualizados')}
                  className="text-xs font-semibold text-rose-500 hover:text-rose-400 transition-colors inline-flex items-center gap-1"
                >
                  <span>{t.home.viewAll}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {recentUpdates.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => navigate(`/obra/${w.id}`)}
                    className="flex items-center gap-4 p-3 rounded-xl bg-zinc-50 dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 hover:border-rose-500/40 transition-colors text-left group"
                  >
                    <div className="w-16 h-22 rounded-lg overflow-hidden shrink-0 bg-zinc-200 dark:bg-zinc-900">
                      <img
                        src={w.coverUrl || '/src/assets/images/cover_atelier_cinzas_1797483040116.jpg'}
                        alt={w.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="font-display text-sm font-semibold text-zinc-900 dark:text-white truncate group-hover:text-rose-500 transition-colors">
                        {w.title}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                        {w.authorName}
                      </div>
                      <div className="text-xs text-zinc-600 dark:text-zinc-300 tabular-nums">
                        Capítulo {w.chaptersCount} · {t.formats[w.format]}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Recent Releases */}
          {recentReleases.length > 0 && (
            <SectionGrid
              title={t.home.recentReleasesTitle}
              onViewAll={() => navigate('/catalogo?ordenar=recentes')}
              viewAllLabel={t.home.viewAll}
            >
              {recentReleases.map((w) => (
                <WorkCard key={w.id} work={w} />
              ))}
            </SectionGrid>
          )}

          {/* Top Rated */}
          {topRatedWorks.length > 0 && (
            <SectionGrid
              title={t.home.topRatedTitle}
              icon={<Star className="w-4 h-4 text-amber-400" />}
              onViewAll={() => navigate('/catalogo?ordenar=avaliados')}
              viewAllLabel={t.home.viewAll}
            >
              {topRatedWorks.map((w) => (
                <WorkCard key={w.id} work={w} />
              ))}
            </SectionGrid>
          )}

          {/* Personalized Recommendations */}
          {recommendedWorks.length > 0 && (
            <SectionGrid
              title={t.home.recommendedTitle}
              icon={<Sparkles className="w-4 h-4 text-rose-400" />}
              onViewAll={() => navigate('/catalogo')}
              viewAllLabel={t.home.viewAll}
            >
              {recommendedWorks.map((w) => (
                <WorkCard key={w.id} work={w} />
              ))}
            </SectionGrid>
          )}
        </>
      )}
    </main>
  );
}

function SectionGrid({
  title,
  icon,
  onViewAll,
  viewAllLabel,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  onViewAll: () => void;
  viewAllLabel: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          {icon}
          <h2 className="font-display text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white">
            {title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onViewAll}
          className="text-xs font-semibold text-rose-500 hover:text-rose-400 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0"
        >
          <span>{viewAllLabel}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4 sm:gap-5">
        {children}
      </div>
    </section>
  );
}
