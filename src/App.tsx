import { lazy, Suspense } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { AppProvider, useApp } from './contexts/AppContext';
import { HomePage } from './pages/HomePage';

const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })),
);
const AuthPage = lazy(() =>
  import('./pages/AuthPage').then((m) => ({ default: m.AuthPage })),
);
const AuthorPublicPage = lazy(() =>
  import('./pages/AuthorPublicPage').then((m) => ({ default: m.AuthorPublicPage })),
);
const AuthorStudioPage = lazy(() =>
  import('./pages/AuthorStudioPage').then((m) => ({ default: m.AuthorStudioPage })),
);
const CatalogPage = lazy(() =>
  import('./pages/CatalogPage').then((m) => ({ default: m.CatalogPage })),
);
const ProfilePage = lazy(() =>
  import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const ReaderPage = lazy(() =>
  import('./pages/ReaderPage').then((m) => ({ default: m.ReaderPage })),
);
const WorkDetailPage = lazy(() =>
  import('./pages/WorkDetailPage').then((m) => ({ default: m.WorkDetailPage })),
);

function RouteFallback() {
  return (
    <div className="min-h-[55vh] flex items-center justify-center px-4">
      <div className="w-7 h-7 rounded-full border-2 border-zinc-700 border-t-rose-500 animate-spin" aria-label="Carregando página" />
    </div>
  );
}

function AppRoutes() {
  const { route } = useApp();

  const cleanPath = route.replace(/\/+$/, '') || '/';
  const segments = cleanPath.split('/').filter(Boolean);

  let page = <HomePage />;

  if (cleanPath === '/' || cleanPath === '') {
    page = <HomePage />;
  } else if (cleanPath === '/catalogo') {
    page = <CatalogPage />;
  } else if (cleanPath === '/entrar') {
    page = <AuthPage />;
  } else if (cleanPath === '/perfil') {
    page = <ProfilePage />;
  } else if (cleanPath === '/autores') {
    page = <AuthorStudioPage />;
  } else if (cleanPath === '/admin') {
    page = <AdminPage />;
  } else if (segments[0] === 'obra' && segments[1]) {
    page = <WorkDetailPage workId={segments[1]} />;
  } else if (segments[0] === 'ler' && segments[1] && segments[2]) {
    page = <ReaderPage workId={segments[1]} chapterId={segments[2]} />;
  } else if (segments[0] === 'autor' && segments[1]) {
    page = <AuthorPublicPage authorId={segments[1]} />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#0B0C10] text-zinc-900 dark:text-[#F4F4F6] transition-colors duration-150">
      <Navbar />
      <div className="flex-1">
        <Suspense fallback={<RouteFallback />}>{page}</Suspense>
      </div>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </ErrorBoundary>
  );
}
