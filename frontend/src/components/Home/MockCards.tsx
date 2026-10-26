import {
  ArrowDownToLine,
  ArrowUpRight,
  Banknote,
  ChevronRight,
  CreditCard,
  FilePlus2,
  Plus,
  Settings2,
  Wallet,
} from 'lucide-react';
export function DashboardToolbar() {
  return (
    <div className="dashboard-toolbar">
      <div className="toolbar-placeholder">
        <ArrowDownToLine size={17} />
        Скачать выписку
      </div>
      <div className="toolbar-placeholder">
        <FilePlus2 size={17} />
        Импорт платежей
      </div>
      <div className="toolbar-placeholder">
        <Banknote size={17} />
        Создать платёж
      </div>
      <div className="toolbar-placeholder muted-toolbar">Ещё</div>
      <span className="demo-chip">ДЕМО-КАБИНЕТ</span>
    </div>
  );
}
export function BalancePanel() {
  return (
    <section className="balance-banner" aria-label="Демонстрационные банковские данные">
      <div className="balance-main">
        <p className="balance-label">Общий баланс · демо</p>
        <h2>
          2 524 550 000<span>,00 ₽</span>
        </h2>
        <p className="overdraft">
          <ArrowUpRight size={15} /> 10 800 570 344,95 ₽ с овердрафтом
        </p>
        <div className="currencies">
          <span>4 000,00 CNY</span>
          <i />
          <span>40 000,00 KZT</span>
          <small>+5</small>
        </div>
        <div className="credit-line">
          <span className="green-plus">+</span>
          <span>Кредитные возможности для бизнеса</span>
          <span className="approved">ДЕМО</span>
        </div>
        <div className="balance-links">
          <div>
            <span className="dark-icon">
              <Wallet size={19} />
            </span>
            <span>
              Счета<small>2 в рублях, 2 в валюте</small>
            </span>
            <ChevronRight size={15} />
          </div>
          <div>
            <span className="dark-icon">
              <Plus size={19} />
            </span>
            <span>
              Заказать
              <br />
              бизнес-карту
            </span>
          </div>
        </div>
      </div>
      <div className="work-panel">
        <h3>Дела в работе</h3>
        {[
          ['Подписать и отправить', '1'],
          ['В работе у банка', '7'],
          ['Отклонённые', '4'],
          ['Черновики', '1'],
          ['Оплатить', '1'],
          ['Доработать', '0'],
        ].map(([label, count], index) => (
          <div key={label} className={index === 5 ? 'work-muted' : ''}>
            <span>{label}</span>
            <b className={index < 3 ? 'count-red' : ''}>{count}</b>
          </div>
        ))}
        <div>
          <span>Принять предложение</span>
          <b>3</b>
        </div>
      </div>
      <div className="card-promo">
        <h3>Умная карта для всех</h3>
        <p>Кешбэк, бонусы и удобные платежи</p>
        <div className="bank-card">
          <div className="card-alpha">А</div>
          <div className="card-chip" />
          <div className="card-number">1010 •••• 1010</div>
          <CreditCard className="card-network" size={28} />
        </div>
        <span className="card-caption">Бизнес-карта</span>
      </div>
      <div className="banner-bottom">
        <span>Реквизиты</span>
        <span>Тариф</span>
        <span>Демонстрационные данные</span>
      </div>
    </section>
  );
}
export function MockCards() {
  return (
    <div className="summary-grid">
      <section className="panel applications">
        <div className="panel-heading">
          <h3>
            Активные заявки <span>9</span>
          </h3>
          <ChevronRight size={17} />
        </div>
        <div className="application-row">
          <strong>Лизинг</strong>
          <span className="blue-badge">НА ПОДПИСЬ</span>
          <p>75 000 ₽</p>
          <small>Демонстрационная заявка</small>
        </div>
        <div className="application-row">
          <strong>Факторинг</strong>
          <p>Для развития бизнеса</p>
          <small>Демонстрационные данные</small>
        </div>
      </section>
      <section className="panel risk-panel">
        <div className="panel-heading">
          <h3>Кредиты</h3>
          <ChevronRight size={17} />
        </div>
        <div className="risk-gauge">
          <span>
            <Wallet size={22} />
            <strong>Финансы под контролем</strong>
            <small>Демонстрационный обзор</small>
          </span>
        </div>
      </section>
      <section className="panel mini-panel">
        <span className="summary-icon">
          <Banknote size={23} />
        </span>
        <h3>Платежи</h3>
        <p>
          Все операции
          <br />в одном месте
        </p>
        <span className="mock-card-caption">Демо-раздел</span>
      </section>
      <section className="panel mini-panel">
        <span className="summary-icon">
          <Settings2 size={23} />
        </span>
        <h3>Настройки</h3>
        <p>
          Ваш кабинет.
          <br />
          Ваши правила.
        </p>
        <span className="mock-card-caption">Демо-раздел</span>
      </section>
    </div>
  );
}
