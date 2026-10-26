import { useLayoutEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { MainLayout } from './components/Layout/MainLayout';
import { HomePage } from './pages/HomePage';
import { FeedPage } from './pages/FeedPage';
import { visitPage } from './telemetry/tracker';

export function AppRoutes() {
  const location = useLocation();
  const type = useNavigationType();
  const initial = useRef(true);
  useLayoutEffect(() => {
    if (location.pathname === '/recommendations') return;
    const navigation = performance.getEntriesByType('navigation')[0] as
      PerformanceNavigationTiming | undefined;
    const kind = initial.current
      ? navigation?.type === 'reload'
        ? 'reload'
        : 'initial'
      : type === 'POP'
        ? 'history'
        : 'route';
    visitPage(location.pathname === '/feed' ? 'feed' : 'lk', kind, location.key);
    initial.current = false;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.key, location.pathname, type]);
  return (
    <Routes>
      <Route element={<MainLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/feed" element={<FeedPage />} />
        <Route path="/recommendations" element={<Navigate to="/feed" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
