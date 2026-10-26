import { useSyncExternalStore } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, ChevronDown, LogOut, Search } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { request, mockSnapshot, subscribeMock } from '../../api/client';
import { uuid } from '../../telemetry/ids';
import { useSession } from '../../context/SessionContext';

export function Header() {
  const { identity, logout } = useSession();
  const navigate = useNavigate();
  const mock = useSyncExternalStore(subscribeMock, mockSnapshot);
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => request<{ status: string }>('/health', uuid()),
    retry: false,
    refetchInterval: 30000,
    refetchOnWindowFocus: false,
  });
  return (
    <header className="header">
      <Link className="brand" to="/" aria-label="Альфа-Бизнес, главная">
        <span className="brand-mark">
          А<span />
        </span>
        <span>Альфа-Бизнес</span>
      </Link>
      <div className="header-center">
        <span
          className={`health-dot ${health.data?.status === 'ok' ? 'online' : ''}`}
          title={health.data?.status === 'ok' ? 'Сервис доступен' : 'Нет соединения с сервером'}
          aria-label={health.data?.status === 'ok' ? 'Сервис доступен' : 'Сервер недоступен'}
        />
        {mock && <span className="mock-badge">MOCK</span>}
      </div>
      <div className="header-tools">
        <label className="header-search">
          <Search size={17} />
          <input aria-label="Поиск по сервисам" placeholder="Поиск" disabled />
        </label>
        <Bell size={18} className="header-bell" aria-label="Уведомления" />
        <div className="header-divider" />
        <div className="company-avatar">{identity.assignment ? 'Б' : 'А'}</div>
        <div className="header-company">
          <strong>{identity.assignment ? 'Моя компания' : 'Ваш бизнес'}</strong>
          <span>{identity.assignment ? identity.assignment.company_id : 'Личный кабинет'}</span>
        </div>
        <ChevronDown size={14} className="header-chevron" />
        <div className="profile-pill">
          <span className="profile-avatar">А</span>
          <span>Альфа Босс</span>
        </div>
        <button
          className="icon-button logout"
          aria-label="Выйти из компании"
          title="Выйти"
          disabled={!identity.assignment}
          onClick={() => {
            logout();
            navigate('/');
          }}
        >
          <LogOut size={18} />
        </button>
      </div>
    </header>
  );
}
