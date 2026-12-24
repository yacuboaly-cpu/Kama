import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ExternalLink, Heart, User as UserIcon } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { useApp } from '../contexts/AppContext';
import { WorkCard } from '../components/WorkCard';
import { DEMO_AUTHORS } from '../data/demoWorks';
import { db } from '../lib/firebase';
import { UserProfile } from '../types/platform';

export function AuthorPublicPage({ authorId }: { authorId: string }) {
  const { works, navigate } = useApp();
  const [author, setAuthor] = useState<UserProfile | null>(DEMO_AUTHORS[authorId] || null);
  const [supportMessage, setSupportMessage] = useState('');

  useEffect(() => {
    if (DEMO_AUTHORS[authorId]) {
      setAuthor(DEMO_AUTHORS[authorId]);
      return;
    }
    getDoc(doc(db, 'users', authorId))
      .then((snap) => {
        if (snap.exists()) setAuthor(snap.data() as UserProfile);
      })
      .catch(() => {});
  }, [authorId]);

  const authorWorks = useMemo(
    () => works.filter((w) => w.authorId === authorId && w.moderationStatus === 'approved'),
    [works, authorId],
  );

  const totalViews = authorWorks.reduce((acc, w) => acc + (w.viewsCount || 0), 0);

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-10">
      <button
        type="button"
        onClick={() => navigate('/catalogo')}
        className="inline-flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400 hover:text-white"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Voltar</span>
      </button>

      <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex items-start sm:items-center gap-5">
          <div className="w-20 h-20 rounded-full overflow-hidden bg-zinc-200 dark:bg-[#0B0C10] border border-white/10 shrink-0 flex items-center justify-center">
            {author?.avatarUrl ? (
              <img
                src={author.avatarUrl}
                alt={author.username}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <UserIcon className="w-8 h-8 text-zinc-500" />
            )}
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-zinc-900 dark:text-white">
              {author?.username || authorWorks[0]?.authorName || 'Criador Independente'}
            </h1>
            <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl">
              {author?.bio || 'Autor independente publicando histórias originais na plataforma Koma.'}
            </p>
            <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-500 tabular-nums">
              <span>{authorWorks.length} obras publicadas</span>
              <span aria-hidden="true">·</span>
              <span>{totalViews.toLocaleString('pt-BR')} leituras totais</span>
              {author?.socialLink && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={author.socialLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-rose-500 hover:underline"
                  >
                    <span>Portfólio</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              setSupportMessage('O Programa de Apoio aos Criadores será habilitado na Fase 2 com moedas virtuais.')
            }
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold min-h-[44px]"
          >
            <Heart className="w-4 h-4" />
            <span>Apoiar Criador</span>
          </button>
          {supportMessage && <p className="text-xs text-zinc-400 max-w-xs">{supportMessage}</p>}
        </div>
      </section>

      <section className="space-y-5">
        <h2 className="font-display text-xl font-bold text-zinc-900 dark:text-white">
          Obras de {author?.username || authorWorks[0]?.authorName || 'Autor'}
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
          {authorWorks.map((w) => (
            <WorkCard key={w.id} work={w} />
          ))}
        </div>
      </section>
    </main>
  );
}
