import { useCallback, useRef, useState } from 'react';
import type { RecommendationTarget } from '../api/types';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  MessageCircle,
  Newspaper,
  Sparkles,
} from 'lucide-react';
import { useSession } from '../context/SessionContext';
import { CompanyContext, CompanyLogin } from './HomePage';
import { FeedList } from '../components/Feed/FeedList';
import { ReadinessSurvey, DecisionFollowup } from '../components/Feed/Surveys';
import { ChatArea } from '../components/Chat/ChatArea';

function FeedWorkspace() {
  const { identity, dev, legacyUserId, setLegacyUserId } = useSession();
  const [tab, setTab] = useState('feed');
  const [studied, setStudied] = useState<RecommendationTarget | null>(null);
  const [delivery, setDelivery] = useState<string | null>(null);
  const [eligible, setEligible] = useState<RecommendationTarget[]>([]);
  const currentDelivery = useRef<string | null>(null);
  const onDelivery = useCallback((id: string | null) => {
    if (id !== currentDelivery.current) {
      currentDelivery.current = id;
      setStudied(null);
      setEligible([]);
      setDelivery(id);
    }
  }, []);
  const onStudy = useCallback((target: RecommendationTarget) => {
    if (target.delivery_id === currentDelivery.current) setStudied(target);
  }, []);
  const onEligible = useCallback((target: RecommendationTarget, value: boolean) => {
    if (target.delivery_id !== currentDelivery.current) return;
    setEligible((previous) => {
      const rest = previous.filter((item) => item.recommendation_id !== target.recommendation_id);
      return value ? [target, ...rest] : rest;
    });
  }, []);
  const activeStudy = studied?.delivery_id === delivery ? studied : null;
  const activeDecision = eligible.find((item) => item.delivery_id === delivery);
  return (
    <>
      <CompanyContext />
      <div className="feed-tabs" role="tablist" aria-label="Раздел рекомендаций">
        <button
          id="feed-tab"
          role="tab"
          aria-selected={tab === 'feed'}
          aria-controls="feed-panel"
          onClick={() => setTab('feed')}
        >
          <Newspaper size={17} />
          Лента
        </button>
        <button
          id="chat-tab"
          role="tab"
          aria-selected={tab === 'chat'}
          aria-controls="chat-panel"
          onClick={() => setTab('chat')}
        >
          <MessageCircle size={17} />
          Чат
        </button>
        {dev && (
          <button
            id="legacy-tab"
            role="tab"
            aria-selected={tab === 'legacy'}
            aria-controls="legacy-panel"
            onClick={() => setTab('legacy')}
          >
            Legacy ID
          </button>
        )}
      </div>
      <div hidden={tab !== 'legacy'}>
        {dev && (
          <section
            className="panel legacy-panel"
            id="legacy-panel"
            role="tabpanel"
            aria-labelledby="legacy-tab"
          >
            <h2>Legacy-профиль</h2>
            <label>
              user_id
              <select
                value={legacyUserId}
                onChange={(event) => setLegacyUserId(event.target.value)}
              >
                {(import.meta.env.VITE_DEMO_USER_IDS || '1,2,3,4,5,6,7,8,9,10')
                  .split(',')
                  .map((id: string) => (
                    <option key={id.trim()} value={id.trim()}>
                      {id.trim()}
                    </option>
                  ))}
              </select>
            </label>
            <p>Используется только для legacy push и чата.</p>
          </section>
        )}
      </div>
      <div hidden={tab !== 'chat'}>
        <ChatArea key={`${identity.assignment?.assignment_id}:${dev ? legacyUserId : 'company'}`} />
      </div>
      <div hidden={tab !== 'feed'}>
        <div className="feed-layout" id="feed-panel" role="tabpanel" aria-labelledby="feed-tab">
          <div>
            <div className="section-title">
              <h2>Для вашей компании</h2>
              <span>Персональная подборка</span>
            </div>
            <FeedList onStudy={onStudy} onEligible={onEligible} onDelivery={onDelivery} />
            {activeDecision && identity.actor_kind === 'human' && (
              <DecisionFollowup
                key={`${activeDecision.delivery_id}:${activeDecision.recommendation_id}`}
                deliveryId={activeDecision.delivery_id}
                recommendationId={activeDecision.recommendation_id}
                recommendationTitle={activeDecision.title}
              />
            )}
          </div>
          <aside className={`feed-aside ${activeStudy ? 'has-survey' : ''}`}>
            {activeStudy ? (
              <ReadinessSurvey
                key={`${activeStudy.delivery_id}:${activeStudy.recommendation_id}`}
                deliveryId={activeStudy.delivery_id}
                recommendationId={activeStudy.recommendation_id}
                recommendationTitle={activeStudy.title}
              />
            ) : (
              <section className="panel feed-guide">
                <span className="guide-icon">
                  <Sparkles size={23} />
                </span>
                <h3>
                  От новости
                  <br />к решению
                </h3>
                <p>Читайте, что произошло, оценивайте влияние и выбирайте следующий шаг.</p>
                <div>
                  <span>01</span>
                  <p>Событие и проверяемые источники</p>
                </div>
                <div>
                  <span>02</span>
                  <p>Влияние на вашу компанию</p>
                </div>
                <div>
                  <span>03</span>
                  <p>Конкретная рекомендация</p>
                </div>
                <span className="guide-footer">
                  Всё важное — в одной ленте
                  <ArrowUpRight size={16} />
                </span>
              </section>
            )}
            <div className="save-hint">
              <Bookmark size={18} />
              <p>Сохраняйте рекомендации, чтобы вернуться к ним при принятии решения.</p>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}

export function FeedPage() {
  const { identity } = useSession();
  return (
    <div className="feed-page" data-testid="feed-page">
      <Link className="back-link" to="/">
        <ArrowLeft size={15} />
        Главная
      </Link>
      <div className="page-title-row">
        <div>
          <span className="eyebrow">АЛЬФА-БИЗНЕС · АНАЛИТИКА</span>
          <h1>
            Новостные рекомендации<span className="title-dot">.</span>
          </h1>
          <p>Главное из новостей. С учётом вашего бизнеса.</p>
        </div>
        <span className="page-title-icon">
          <Newspaper size={34} strokeWidth={1.3} />
        </span>
      </div>
      {identity.assignment ? (
        <FeedWorkspace key={identity.assignment.assignment_id} />
      ) : (
        <CompanyLogin compact />
      )}
    </div>
  );
}
