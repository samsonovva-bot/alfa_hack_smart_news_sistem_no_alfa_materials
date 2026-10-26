import { useEffect } from 'react';
import { ArrowRight, Building2, RefreshCw } from 'lucide-react';
import { DashboardGrid, DashboardTop } from '../components/Home/DashboardGrid';
import { NotificationCard } from '../components/Notification/NotificationCard';
import { Button } from '../components/UI/Button';
import { useSession } from '../context/SessionContext';
import { useToast } from '../components/UI/Toast';

export function CompanyLogin({ compact = false }: { compact?: boolean }) {
  const { login, loading, error } = useSession();
  const toast = useToast();
  useEffect(() => {
    if (error) toast();
  }, [error, toast]);
  return (
    <section className={`panel login-panel ${compact ? 'compact-login' : ''}`}>
      <div className="login-symbol">
        <Building2 size={24} />
      </div>
      <div>
        <span className="eyebrow">ДЛЯ ВАШЕЙ КОМПАНИИ</span>
        <h2>Бизнес меняется. Будьте на шаг впереди.</h2>
        <p>Войдите, чтобы увидеть новости и рекомендации с учётом профиля компании.</p>
        {error && (
          <div className="login-error" role="alert">
            {error}
          </div>
        )}
      </div>
      <Button
        variant="primary"
        data-testid="company-login"
        aria-label={error ? 'Повторить вход' : 'Войти'}
        loading={loading}
        onClick={() => void login()}
      >
        {error ? (
          <>
            <RefreshCw size={17} />
            Повторить
          </>
        ) : (
          <>
            Войти
            <ArrowRight size={18} />
          </>
        )}
      </Button>
    </section>
  );
}
export function CompanyContext() {
  const { identity } = useSession();
  const company = identity.assignment;
  if (!company) return null;
  return (
    <div
      className="company-context"
      data-testid="company-context"
      data-company-id={company.company_id}
    >
      <span className="company-context-icon">
        <Building2 size={17} />
      </span>
      <strong>Профиль компании</strong>
      {[
        company.display_profile.industry,
        company.display_profile.size,
        company.display_profile.geography,
      ]
        .filter(Boolean)
        .map((value, index) => (
          <span key={`${index}-${value}`}>{value}</span>
        ))}
    </div>
  );
}
export function HomePage() {
  const { identity } = useSession();
  return (
    <div className="home-page" data-testid="home-page">
      <DashboardTop />
      {identity.assignment ? (
        <>
          <CompanyContext />
          <NotificationCard />
        </>
      ) : (
        <CompanyLogin />
      )}
      <DashboardGrid />
    </div>
  );
}
