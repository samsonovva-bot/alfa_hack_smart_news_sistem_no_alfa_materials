import { getIdentity, uuid } from '../telemetry/ids';
import type { Feed, News } from './types';

export const supportsMock = (path: string) =>
  [
    '/api/demo/assignment',
    '/api/feed',
    '/api/recommendation-actions',
    '/api/feedback',
    '/api/telemetry/events',
  ].includes(path) || path.startsWith('/api/push?');
const articles: News[] = [
  {
    news_id: 'demo-news-101',
    recommendation_id: 'demo-rec-101',
    position: 1,
    title: 'Стоимость финансирования: что учесть в планах компании',
    news_text:
      'Демонстрационный материал. Изменение условий кредитования может повлиять на стоимость оборотного капитала и планы по инвестициям. Актуальные решения и официальные публикации доступны на сайте Банка России.',
    interpretation:
      'Если компания использует заёмные средства, пересмотр ставки может изменить расходы на обслуживание долга. Оценка зависит от условий конкретного договора.',
    recommendation:
      'Проверьте сроки пересмотра ставок по действующим кредитам. Сопоставьте план платежей с прогнозом денежного потока и обсудите доступные условия с вашим менеджером.',
    published_at: null,
    published_at_status: 'unknown',
    sources: [{ source_id: 'demo-source-cbr', title: 'Банк России', url: 'https://www.cbr.ru/' }],
  },
  {
    news_id: 'demo-news-102',
    recommendation_id: 'demo-rec-102',
    position: 2,
    title: 'Расчёты с поставщиками: устойчивость цепочки поставок',
    news_text:
      'Демонстрационный материал. Сроки поставок и условия расчётов с контрагентами влияют на потребность бизнеса в оборотных средствах. Здесь показан пример структуры новости, а не сообщение о произошедшем событии.',
    interpretation:
      'Изменение условий оплаты может увеличить кассовый разрыв. Значимость зависит от доли конкретного поставщика в закупках компании.',
    recommendation:
      'Составьте список ключевых поставщиков и уточните сроки оплаты. Оцените сценарий задержки поставки и необходимый запас ликвидности.',
    published_at: null,
    published_at_status: 'unknown',
    sources: [
      {
        source_id: 'demo-source-economy',
        title: 'Минэкономразвития России',
        url: 'https://www.economy.gov.ru/',
      },
    ],
  },
  {
    news_id: 'demo-news-103',
    recommendation_id: 'demo-rec-103',
    position: 3,
    title: 'Поддержка бизнеса: подготовка к отбору программ',
    news_text:
      'Демонстрационный материал. Условия программ поддержки различаются по региону, отрасли и размеру компании. Наличие подходящей программы необходимо проверять по официальным источникам.',
    interpretation:
      'Программа может быть полезна, если компания соответствует требованиям и готова предоставить подтверждающие документы.',
    recommendation:
      'Проверьте доступные меры на портале МСП.РФ. Сверьте отрасль, регион и требования к участникам с профилем компании.',
    published_at: null,
    published_at_status: 'unknown',
    sources: [{ source_id: 'demo-source-msp', title: 'МСП.РФ', url: 'https://мсп.рф/' }],
  },
];
const demoUserIds = (import.meta.env.VITE_DEMO_USER_IDS || '1,2,3,4,5,6,7,8,9,10')
  .split(',')
  .map((id: string) => id.trim())
  .filter(Boolean);
export async function mockRequest(
  path: string,
  raw: unknown,
  operationId: string,
): Promise<unknown> {
  await new Promise((resolve) => setTimeout(resolve, 180));
  const body = (raw ?? {}) as Record<string, unknown>;
  const identity = getIdentity();
  const common = {
    request_id: uuid(),
    operation_id: operationId,
    company_id: identity.assignment?.company_id,
    assignment_id: identity.assignment?.assignment_id,
    versions: { backend: 'mock-v1', model: null, profile: null },
  };
  if (path === '/api/demo/assignment')
    return {
      ...common,
      assignment_id: uuid(),
      company_id: demoUserIds[Math.floor(Math.random() * demoUserIds.length)] || '1',
      profile_snapshot_id: uuid(),
      profile_mode: 'demo',
      display_profile: {
        industry: 'Производство',
        size: 'Средний бизнес',
        geography: 'Москва и Московская область',
      },
    };
  if (path.startsWith('/api/push'))
    return {
      ...common,
      delivery_id: `demo-push-${identity.assignment?.assignment_id}`,
      notification_id: `demo-notification-${identity.assignment?.assignment_id}`,
      push_flag: true,
      text: 'Для вашей компании подготовлены новости и рекомендации. Узнайте, какие изменения стоит учесть в работе бизнеса.',
      event_y: 'demo',
      action_x: 'open_feed',
      conditions: [],
      news_ids: articles.map((item) => item.news_id),
    };
  if (path === '/api/feed')
    return {
      ...common,
      delivery_id: `demo-feed-${identity.assignment?.assignment_id}`,
      status: 'ready',
      items: articles,
    } satisfies Omit<Feed, 'company_id' | 'assignment_id'> & {
      company_id: unknown;
      assignment_id: unknown;
    };
  if (path === '/api/telemetry/events')
    return {
      accepted_ids: ((body.events ?? []) as { event_id: string }[]).map((event) => event.event_id),
      duplicate_ids: [],
      rejected: [],
    };
  return {
    ...common,
    status: 'ok',
    action_id: body.action_id,
    response_id: body.response_id,
    version: body.version,
  };
}
