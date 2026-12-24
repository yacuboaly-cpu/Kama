import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Erro inesperado na interface.' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0C10] text-[#F4F4F6] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#13151C] border border-white/10 rounded-2xl p-6 space-y-4">
            <h1 className="text-xl font-semibold text-white">Algo deu errado</h1>
            <p className="text-sm text-zinc-400 break-words">
              Ocorreu uma falha ao carregar os dados desta tela. Tente recarregar a página.
            </p>
            <pre className="text-xs text-rose-300 bg-black/40 p-3 rounded-lg overflow-auto max-h-40">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium transition-colors"
            >
              Recarregar plataforma
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
