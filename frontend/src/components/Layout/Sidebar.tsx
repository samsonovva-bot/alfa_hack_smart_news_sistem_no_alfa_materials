import { NavLink } from 'react-router-dom';
import {
  ArrowLeftRight,
  CreditCard,
  FileText,
  House,
  Landmark,
  LayoutGrid,
  Newspaper,
  Settings2,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';

export function Sidebar() {
  const placeholders = [
    { label: 'Главная', icon: House },
    { label: 'Карты', icon: CreditCard },
    { label: 'Счета', icon: Landmark },
    { label: 'Инвестиции', icon: TrendingUp },
    { label: 'Страхование', icon: ShieldCheck },
  ];
  return (
    <aside className="sidebar" aria-label="Навигация">
      <div className="all-services">
        <LayoutGrid size={20} />
        <span>Все сервисы</span>
      </div>
      <div className="sidebar-rule" />
      <p className="nav-caption">ВАШ БИЗНЕС</p>
      <nav>
        {placeholders.map(({ label, icon: Icon }) => (
          <div key={label} className="nav-item nav-placeholder" aria-disabled="true" title={label}>
            <Icon size={19} strokeWidth={1.6} />
            <span>{label}</span>
          </div>
        ))}
        <NavLink
          to="/feed"
          className={({ isActive }) => `nav-item nav-news ${isActive ? 'active' : ''}`}
          aria-label="Новостные рекомендации"
        >
          <Newspaper size={20} strokeWidth={1.8} />
          <span>
            Новостные
            <br />
            рекомендации
          </span>
          <i className="nav-dot" />
        </NavLink>
      </nav>
      <div className="sidebar-rule" />
      <div className="nav-item nav-placeholder" aria-disabled="true">
        <ArrowLeftRight size={19} />
        <span>Лента операций</span>
      </div>
      <div className="nav-item nav-placeholder" aria-disabled="true">
        <FileText size={19} />
        <span>Документы</span>
      </div>
      <div className="sidebar-bottom">
        <Settings2 size={17} />
        <span>Настроить меню</span>
      </div>
      <div className="demo-label">Демонстрационный кабинет</div>
    </aside>
  );
}
