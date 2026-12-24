import { useEffect, useState } from 'react';
import { KeyRound, Mail, UserPlus } from 'lucide-react';
import { useApp } from '../contexts/AppContext';

type AuthMode = 'login' | 'register' | 'reset';

export function AuthPage() {
  const {
    firebaseUser,
    lastEmail,
    clearLastEmail,
    signInWithGoogle,
    loginWithEmail,
    registerWithEmail,
    resetPassword,
    navigate,
  } = useApp();

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState(lastEmail || '');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (!email && lastEmail) {
      setEmail(lastEmail);
    }
  }, [lastEmail]);

  useEffect(() => {
    if (firebaseUser && firebaseUser.emailVerified) {
      navigate('/perfil');
    }
  }, [firebaseUser, navigate]);

  const mapAuthError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('auth/operation-not-allowed')) {
      return 'O provedor E-mail/Senha ainda não foi ativado no Console do Firebase (Authentication > Sign-in method > Adicionar provedor > E-mail/senha). Ative-o no Console do Firebase ou entre usando "Continuar com Google" abaixo.';
    }
    if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
      return 'E-mail ou senha inválidos.';
    }
    if (msg.includes('auth/email-already-in-use')) {
      return 'Este e-mail já está cadastrado.';
    }
    if (msg.includes('auth/weak-password')) {
      return 'A senha deve ter pelo menos 6 caracteres.';
    }
    if (msg.includes('auth/popup-closed-by-user')) {
      return 'A janela de login foi fechada antes da conclusão.';
    }
    return 'Não foi possível concluir a autenticação. Tente novamente.';
  };

  const handleGoogle = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setLoading(true);
    try {
      await signInWithGoogle();
      navigate('/perfil');
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setLoading(true);
    try {
      if (mode === 'login') {
        await loginWithEmail(email, password);
        navigate('/perfil');
      } else if (mode === 'register') {
        await registerWithEmail(username, email, password);
        setSuccessMsg(
          'Conta criada! Enviamos um link de verificação para o seu e-mail antes de liberar a publicação e comentários.',
        );
      } else {
        await resetPassword(email);
        setSuccessMsg('Enviamos as instruções de recuperação de senha para o seu e-mail.');
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="max-w-md mx-auto px-4 py-12 sm:py-16">
      <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-zinc-200 dark:border-white/10 p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5 text-center">
          <h1 className="font-display text-2xl font-extrabold text-zinc-900 dark:text-white">
            {mode === 'login' && 'Entrar na Koma'}
            {mode === 'register' && 'Criar sua conta'}
            {mode === 'reset' && 'Recuperar senha'}
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Sincronize favoritos, histórico de leitura e acesse o Estúdio de Autores.
          </p>
        </div>

        {/* Google Auth (Primary instant flow) */}
        <button
          type="button"
          onClick={handleGoogle}
          disabled={loading}
          className="w-full py-3 px-4 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 hover:opacity-90 font-semibold text-sm flex items-center justify-center gap-2.5 transition-opacity min-h-[46px]"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
            />
          </svg>
          <span>Continuar com Google</span>
        </button>

        <div className="relative flex items-center justify-center text-xs text-zinc-500">
          <span className="border-t border-zinc-200 dark:border-white/10 flex-1" />
          <span className="px-3">ou use seu e-mail</span>
          <span className="border-t border-zinc-200 dark:border-white/10 flex-1" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Nome de usuário
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={40}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Ex: Akira_Leitor"
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">E-mail</label>
              {lastEmail && email === lastEmail && mode === 'login' && (
                <button
                  type="button"
                  onClick={() => {
                    clearLastEmail();
                    setEmail('');
                    setPassword('');
                  }}
                  className="text-[11px] text-rose-500 hover:text-rose-400"
                >
                  Usar outro e-mail
                </button>
              )}
            </div>
            <input
              type="email"
              name="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="voce@exemplo.com"
              className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>

          {mode !== 'reset' && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">Senha</label>
              <input
                type="password"
                name="password"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-50 dark:bg-[#0B0C10] border border-zinc-200 dark:border-white/10 text-sm focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 leading-relaxed">
              {errorMsg}
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-400 leading-relaxed">
              {successMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors min-h-[44px]"
          >
            {mode === 'login' && (
              <>
                <Mail className="w-4 h-4" />
                <span>Entrar</span>
              </>
            )}
            {mode === 'register' && (
              <>
                <UserPlus className="w-4 h-4" />
                <span>Criar conta</span>
              </>
            )}
            {mode === 'reset' && (
              <>
                <KeyRound className="w-4 h-4" />
                <span>Enviar link de recuperação</span>
              </>
            )}
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 pt-2 border-t border-zinc-200 dark:border-white/8">
          {mode !== 'register' ? (
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className="hover:text-rose-500 font-medium"
            >
              Não tem conta? Cadastre-se
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className="hover:text-rose-500 font-medium"
            >
              Já possui conta? Entrar
            </button>
          )}

          {mode !== 'reset' && (
            <button
              type="button"
              onClick={() => {
                setMode('reset');
                setErrorMsg('');
                setSuccessMsg('');
              }}
              className="hover:text-rose-500"
            >
              Esqueci minha senha
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
