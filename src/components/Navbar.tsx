import { BookOpen, Compass, Home, PenTool, Shield, User as UserIcon } from 'lucide-react';
import { useApp } from '../contexts/AppContext';

export function Navbar() {
  const { route, navigate, t, firebaseUser, userProfile, isAdmin } = useApp();

  const isReaderRoute = route.startsWith('/ler/');
  if (isReaderRoute) return null;

  const isActive = (path: string) => {
    if (path === '/') return route === '/';
    return route.startsWith(path);
  };

  const navLinkClass = (path: string) =>
    `text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 py-1 border-b-2 ${
      isActive(path)
        ? 'text-white dark:text-white text-zinc-900 border-rose-500'
        : 'text-zinc-600 dark:text-zinc-400 border-transparent hover:text-zinc-900 dark:hover:text-white'
    }`;

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-zinc-200 dark:border-white/8 bg-white/90 dark:bg-[#0B0C10]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => navigate('/')}
            className="font-display text-xl font-extrabold tracking-tight text-zinc-900 dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 rounded"
          >
            {t.brandName}
          </button>

          {/* Zone 2: 4-5 Concise Single-line Navigation Links */}
          <nav className="hidden md:flex items-center gap-7" aria-label="Navegação principal">
            <button type="button" onClick={() => navigate('/')} className={navLinkClass('/')}>
              {t.nav.home}
            </button>
            <button type="button" onClick={() => navigate('/catalogo')} className={navLinkClass('/catalogo')}>
              {t.nav.catalog}
            </button>
            <button type="button" onClick={() => navigate('/autores')} className={navLinkClass('/autores')}>
              {t.nav.authors}
            </button>
            <button type="button" onClick={() => navigate('/perfil')} className={navLinkClass('/perfil')}>
              {t.nav.library}
            </button>
            {isAdmin && (
              <button type="button" onClick={() => navigate('/admin')} className={navLinkClass('/admin')}>
                {t.nav.admin}
              </button>
            )}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            {firebaseUser ? (
              <button
                type="button"
                onClick={() => navigate('/perfil')}
                className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-zinc-100 dark:bg-[#171923] hover:bg-zinc-200 dark:hover:bg-[#1E212E] text-sm font-medium text-zinc-900 dark:text-zinc-100 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                {userProfile?.avatarUrl ? (
                  <img
                    src={userProfile.avatarUrl}
                    alt={userProfile.username}
                    referrerPolicy="no-referrer"
                    className="w-6 h-6 rounded-full object-cover"
                  />
                ) : (
                  <UserIcon className="w-4 h-4 text-rose-500" />
                )}
                <span className="max-w-[120px] truncate">{userProfile?.username || t.nav.profile}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/entrar')}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                {t.nav.login}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Navigation) */}
      <nav
        aria-label="Navegação móvel"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 dark:bg-[#0B0C10]/95 backdrop-blur-md border-t border-zinc-200 dark:border-white/8 grid items-center ${
          isAdmin ? 'grid-cols-5' : 'grid-cols-4'
        }`}
      >
        <button
          type="button"
          onClick={() => navigate('/')}
          className={`flex flex-col items-center justify-center h-full min-h-[44px] text-[11px] font-medium transition-colors ${
            isActive('/') ? 'text-rose-500' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Home className="w-5 h-5" />
          <span className="mt-0.5">{t.nav.home}</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/catalogo')}
          className={`flex flex-col items-center justify-center h-full min-h-[44px] text-[11px] font-medium transition-colors ${
            isActive('/catalogo') ? 'text-rose-500' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Compass className="w-5 h-5" />
          <span className="mt-0.5">{t.nav.catalog}</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/autores')}
          className={`flex flex-col items-center justify-center h-full min-h-[44px] text-[11px] font-medium transition-colors ${
            isActive('/autores') ? 'text-rose-500' : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <PenTool className="w-5 h-5" />
          <span className="mt-0.5">{t.nav.authors}</span>
        </button>
        <button
          type="button"
          onClick={() => navigate(firebaseUser ? '/perfil' : '/entrar')}
          className={`flex flex-col items-center justify-center h-full min-h-[44px] text-[11px] font-medium transition-colors ${
            isActive('/perfil') || isActive('/entrar')
              ? 'text-rose-500'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <BookOpen className="w-5 h-5" />
          <span className="mt-0.5">{firebaseUser ? t.nav.library : t.nav.login}</span>
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() => navigate('/admin')}
            className={`flex flex-col items-center justify-center h-full min-h-[44px] px-0.5 text-[10px] font-medium transition-colors ${
              isActive('/admin') ? 'text-rose-500' : 'text-zinc-500 dark:text-zinc-400'
            }`}
          >
            <Shield className="w-5 h-5" />
            <span className="mt-0.5 truncate max-w-full">{t.nav.admin}</span>
          </button>
        )}
      </nav>
    </>
  );
}
