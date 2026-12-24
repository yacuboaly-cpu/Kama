import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { AppProvider, useApp } from './contexts/AppContext';
import { AdminPage } from './pages/AdminPage';
import { AuthPage } from './pages/AuthPage';
import { AuthorPublicPage } from './pages/AuthorPublicPage';
import { AuthorStudioPage } from './pages/AuthorStudioPage';
import { CatalogPage } from './pages/CatalogPage';
import { HomePage } from './pages/HomePage';
import { ProfilePage } from './pages/ProfilePage';
import { ReaderPage } from './pages/ReaderPage';
import { WorkDetailPage } from './pages/WorkDetailPage';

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
      <div className="flex-1">{page}</div>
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
