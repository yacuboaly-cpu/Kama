import { useEffect, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Clock,
  Coins,
  LogOut,
  Save,
  Shield,
  Upload,
  User as UserIcon,
} from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { useApp } from '../contexts/AppContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { LIMITS, sanitizeText, uploadValidatedImage } from '../lib/validation';

export function ProfilePage() {
  const {
    authReady,
    profileLoading,
    firebaseUser,
    userProfile,
    privateInfo,
    isAdmin,
    isAuthor,
    favorites,
    history,
    works,
    navigate,
    logout,
    becomeAuthor,
  } = useApp();

  const [tab, setTab] = useState<'history' | 'favorites' | 'account' | 'monetization'>('history');
  const [username, setUsername] = useState(userProfile?.username || '');
  const [bio, setBio] = useState(userProfile?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(userProfile?.avatarUrl || '');
  const [socialLink, setSocialLink] = useState(userProfile?.socialLink || '');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (userProfile) {
      setUsername((prev) => prev || userProfile.username || '');
      setBio((prev) => prev || userProfile.bio || '');
      setAvatarUrl((prev) => prev || userProfile.avatarUrl || '');
      setSocialLink((prev) => prev || userProfile.socialLink || '');
    }
  }, [userProfile]);

  const historyList = Object.values(history).sort((a, b) =>
    String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')),
  );
  const favList = Object.values(favorites);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback('');
    try {
      const url = await uploadValidatedImage(file, 'avatar');
      setAvatarUrl(url);
      setFeedback('Foto enviada. Clique em "Salvar perfil" para confirmar.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erro no envio da foto.');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !firebaseUser.emailVerified) {
      setFeedback('Entre com uma conta verificada para salvar seu perfil.');
      return;
    }
    const cleanName = sanitizeText(username, LIMITS.usernameMax);
    if (cleanName.length < LIMITS.usernameMin) {
      setFeedback('O nome de usuário precisa de pelo menos 2 caracteres.');
      return;
    }
    setSaving(true);
    setFeedback('');
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        username: cleanName,
        bio: sanitizeText(bio, LIMITS.bioMax),
        avatarUrl: sanitizeText(avatarUrl, LIMITS.urlMax),
        socialLink: sanitizeText(socialLink, 200),
        updatedAt: serverTimestamp(),
      });
      setFeedback('Perfil atualizado com sucesso.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${firebaseUser.uid}`);
    } finally {
      setSaving(false);
    }
  };

  if (!authReady || (firebaseUser && profileLoading && !userProfile)) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-20 text-center">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Restaurando sua conta e biblioteca...
        </p>
      </main>
    );
  }

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Header Banner */}
      <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-zinc-200 dark:bg-[#0B0C10] border border-zinc-300 dark:border-white/10 overflow-hidden flex items-center justify-center shrink-0">
            {userProfile?.avatarUrl || avatarUrl ? (
              <img
                src={avatarUrl || userProfile?.avatarUrl}
                alt={userProfile?.username || 'Avatar'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <UserIcon className="w-7 h-7 text-zinc-400" />
            )}
          </div>
          <div className="space-y-1 min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-zinc-900 dark:text-white truncate">
              {userProfile?.username || (firebaseUser ? firebaseUser.displayName : 'Minha Biblioteca')}
            </h1>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center gap-2">
              <span>
                {isAdmin ? 'Administrador' : isAuthor ? 'Autor Verificado' : 'Leitor'}
              </span>
              {privateInfo?.email && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{privateInfo.email}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {firebaseUser ? (
            <>
              {!isAuthor && (
                <button
                  type="button"
                  onClick={async () => {
                    await becomeAuthor();
                    navigate('/autores');
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold transition-colors min-h-[40px]"
                >
                  Ativar Painel de Autor
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => navigate('/admin')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-100 dark:bg-white/5 hover:bg-zinc-200 dark:hover:bg-white/10 text-xs font-medium min-h-[40px]"
                >
                  <Shield className="w-3.5 h-3.5 text-rose-500" />
                  <span>Administração</span>
                </button>
              )}
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-white/10 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-rose-500 min-h-[40px]"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/entrar')}
              className="px-4 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold min-h-[42px]"
            >
              Entrar ou Criar Conta
            </button>
          )}
        </div>
      </section>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 dark:border-white/8 pb-3">
        {[
          { id: 'history', label: `Histórico (${historyList.length})`, icon: Clock },
          { id: 'favorites', label: `Favoritos (${favList.length})`, icon: Bookmark },
          { id: 'account', label: 'Editar Perfil', icon: UserIcon },
          { id: 'monetization', label: 'Moedas & Assinatura', icon: Coins },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors min-h-[38px] ${
                tab === item.id
                  ? 'bg-rose-600 text-white'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/5'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {tab === 'history' && (
        <section className="space-y-4">
          {historyList.length === 0 ? (
            <div className="py-12 text-center rounded-2xl border border-dashed border-zinc-300 dark:border-white/10 space-y-3">
              <p className="text-sm text-zinc-500">Você ainda não leu nenhum capítulo.</p>
              <button
                type="button"
                onClick={() => navigate('/catalogo')}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold"
              >
                Explorar catálogo
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {historyList.map((item) => (
                <button
                  key={item.workId}
                  type="button"
                  onClick={() => navigate(`/ler/${item.workId}/${item.chapterId}`)}
                  className="flex items-center gap-4 p-3.5 rounded-xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/8 hover:border-rose-500/40 text-left transition-colors"
                >
                  <div className="w-14 h-20 rounded-lg overflow-hidden bg-zinc-200 dark:bg-zinc-900 shrink-0">
                    {item.workCover ? (
                      <img
                        src={item.workCover}
                        alt={item.workTitle}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <BookOpen className="w-5 h-5 text-zinc-500" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="font-display text-sm font-semibold text-zinc-900 dark:text-white truncate">
                      {item.workTitle}
                    </div>
                    <div className="text-xs text-rose-500 font-medium truncate">
                      Cap. {item.chapterNumber} · {item.chapterTitle}
                    </div>
                    <div className="text-xs text-zinc-500 tabular-nums">
                      Página {item.pageIndex + 1} de {item.totalPages}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'favorites' && (
        <section className="space-y-4">
          {favList.length === 0 ? (
            <div className="py-12 text-center rounded-2xl border border-dashed border-zinc-300 dark:border-white/10 space-y-3">
              <p className="text-sm text-zinc-500">Sua lista de favoritos está vazia.</p>
              <button
                type="button"
                onClick={() => navigate('/catalogo')}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold"
              >
                Descobrir obras
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
              {favList.map((fav) => {
                const full = works.find((w) => w.id === fav.workId);
                return (
                  <button
                    key={fav.workId}
                    type="button"
                    onClick={() => navigate(`/obra/${fav.workId}`)}
                    className="text-left space-y-2 group"
                  >
                    <div className="aspect-[3/4] rounded-xl overflow-hidden bg-zinc-200 dark:bg-[#13151C] border border-zinc-200 dark:border-white/8">
                      <img
                        src={
                          fav.workCover ||
                          full?.coverUrl ||
                          '/src/assets/images/cover_eclipse_ferro_1797483038427.jpg'
                        }
                        alt={fav.workTitle}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    </div>
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {fav.workTitle}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {tab === 'account' && (
        <section className="max-w-xl">
          {!firebaseUser ? (
            <div className="p-6 rounded-2xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 space-y-3">
              <p className="text-sm text-zinc-500">
                Faça login para personalizar sua foto, nome de exibição e biografia na nuvem.
              </p>
              <button
                type="button"
                onClick={() => navigate('/entrar')}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-semibold"
              >
                Ir para Login
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleSaveProfile}
              className="p-6 rounded-2xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 space-y-4"
            >
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Foto de perfil (JPG, PNG ou WEBP até 5 MB)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-100 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-xs font-medium cursor-pointer hover:border-rose-500/40">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Enviar arquivo</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleAvatarUpload}
                      className="hidden"
                    />
                  </label>
                  <input
                    type="url"
                    value={avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    placeholder="Ou cole a URL da imagem..."
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Nome de usuário
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={LIMITS.usernameMax}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Bio</label>
                <textarea
                  rows={3}
                  maxLength={LIMITS.bioMax}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Conte um pouco sobre seus gêneros favoritos ou seu trabalho como autor..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Link social / Portfólio
                </label>
                <input
                  type="url"
                  maxLength={200}
                  value={socialLink}
                  onChange={(e) => setSocialLink(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm"
                />
              </div>

              {feedback && <p className="text-xs text-rose-400">{feedback}</p>}

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-semibold"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Salvando...' : 'Salvar perfil'}</span>
              </button>
            </form>
          )}
        </section>
      )}

      {tab === 'monetization' && (
        <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 p-6 space-y-6">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">
              Arquitetura de Monetização (Preparada para Fase 2)
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              Estrutura de carteira, moedas virtuais e assinaturas já modelada no banco de dados. Nenhum pagamento real é processado nesta versão.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/8 space-y-1">
              <div className="text-xs text-zinc-500">Saldo de Moedas Virtuais</div>
              <div className="font-display text-2xl font-bold tabular-nums text-zinc-900 dark:text-white">
                {privateInfo?.coinBalance ?? 0} Koma Coins
              </div>
            </div>
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/8 space-y-1">
              <div className="text-xs text-zinc-500">Plano Atual</div>
              <div className="font-display text-2xl font-bold text-zinc-900 dark:text-white capitalize">
                {privateInfo?.subscriptionTier || 'free'}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/8 space-y-1">
              <div className="text-xs text-zinc-500">Repasse aos Criadores</div>
              <div className="font-display text-2xl font-bold tabular-nums text-emerald-500">
                70% Líquido
              </div>
            </div>
          </div>

          <div className="text-xs text-zinc-500 dark:text-zinc-400 space-y-1 border-t border-zinc-200 dark:border-white/8 pt-4">
            <p>Módulos estruturais prontos: Desbloqueio de capítulos por moedas (`coinCost` / `isLocked`), Assinatura Premium sem anúncios (`subscriptionTier`) e Programa de Apoio aos Criadores.</p>
          </div>
        </section>
      )}
    </main>
  );
}
