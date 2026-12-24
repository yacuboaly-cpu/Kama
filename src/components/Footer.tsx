import { Globe, Moon, Sun } from 'lucide-react';
import { useApp } from '../contexts/AppContext';

export function Footer() {
  const { route, navigate, locale, setLocale, theme, toggleTheme, t, isAdmin } = useApp();

  if (route.startsWith('/ler/')) return null;

  return (
    <footer className="border-t border-zinc-200 dark:border-white/8 bg-zinc-50 dark:bg-[#0B0C10] mt-16 pb-20 md:pb-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="space-y-2 max-w-md">
          <div className="font-display text-lg font-extrabold text-zinc-900 dark:text-white">
            {t.brandName}
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {t.footer.tagline}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-sm text-zinc-600 dark:text-zinc-400">
          <button type="button" onClick={() => navigate('/catalogo')} className="hover:text-zinc-900 dark:hover:text-white transition-colors">
            {t.nav.catalog}
          </button>
          <button type="button" onClick={() => navigate('/autores')} className="hover:text-zinc-900 dark:hover:text-white transition-colors">
            {t.nav.authors}
          </button>
          {isAdmin && (
            <button type="button" onClick={() => navigate('/admin')} className="hover:text-zinc-900 dark:hover:text-white transition-colors">
              {t.nav.admin}
            </button>
          )}

          <div className="flex items-center gap-2 pl-2 border-l border-zinc-200 dark:border-white/10">
            <button
              type="button"
              onClick={() => setLocale(locale === 'pt' ? 'en' : 'pt')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md hover:bg-zinc-200/70 dark:hover:bg-white/5 text-xs font-medium transition-colors min-h-[36px]"
              aria-label="Alternar idioma"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{locale === 'pt' ? 'PT-BR' : 'EN'}</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md hover:bg-zinc-200/70 dark:hover:bg-white/5 text-xs font-medium transition-colors min-h-[36px]"
              aria-label="Alternar tema"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{theme === 'dark' ? 'Claro' : 'Escuro'}</span>
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
