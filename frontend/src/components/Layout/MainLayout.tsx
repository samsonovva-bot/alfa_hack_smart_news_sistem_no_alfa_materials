import { Outlet } from 'react-router-dom';
import { Header } from './Header';
import { Sidebar } from './Sidebar';
export function MainLayout() {
  return (
    <>
      <Header />
      <Sidebar />
      <main className="main">
        <Outlet />
        <footer className="footer">
          <span>© Альфа-Бизнес, 2026</span>
          <span>Демо-сервис новостных рекомендаций</span>
        </footer>
      </main>
    </>
  );
}
