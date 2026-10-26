import { Eye, Settings2 } from 'lucide-react';
import { BalancePanel, DashboardToolbar, MockCards } from './MockCards';
export function DashboardTop() {
  return (
    <>
      <DashboardToolbar />
      <BalancePanel />
    </>
  );
}
export function DashboardGrid() {
  return (
    <>
      <div className="summary-tabs">
        <h2>Сводка</h2>
        <span>Счета на главной</span>
        <span>Мультибанк</span>
        <span>Металлы</span>
        <div>
          <Eye size={18} />
          <Settings2 size={18} />
        </div>
      </div>
      <MockCards />
    </>
  );
}
