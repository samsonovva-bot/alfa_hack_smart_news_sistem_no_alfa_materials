import { ApiError, request } from './client';
import { getIdentity, parseAssignmentSeed } from '../telemetry/ids';
import type { ActionBody, Assignment, Feed, FeedbackBody, Push } from './types';

export const assignment = (operationId: string, signal?: AbortSignal) => {
  const i = getIdentity();
  return request<Assignment>(
    '/api/demo/assignment',
    operationId,
    {
      session_id: i.session_id,
      journey_id: i.journey_id,
      operation_id: operationId,
      ...(i.actor_kind === 'agent'
        ? {
            run_id: i.run_id,
            persona_id: i.persona_id,
            requested_company_id: i.requested_company_id,
            seed: parseAssignmentSeed(i.seed),
            profile_mode: i.profile_mode,
          }
        : {}),
    },
    signal,
  );
};
export const push = async (userId: string | number, operationId: string, signal?: AbortSignal) => {
  const result = await request<Push>(
    `/api/push?user_id=${encodeURIComponent(userId)}`,
    operationId,
    undefined,
    signal,
  );
  if (
    !result ||
    typeof result.push_flag !== 'boolean' ||
    typeof result.delivery_id !== 'string' ||
    (result.text !== null && typeof result.text !== 'string')
  )
    throw new ApiError('INVALID_RESPONSE', 'Некорректный ответ сервера', 502);
  return result;
};
export const feed = async (operationId: string, signal?: AbortSignal) => {
  const result = await request<Feed>(
    '/api/feed',
    operationId,
    { assignment_id: getIdentity().assignment?.assignment_id, operation_id: operationId },
    signal,
  );
  if (
    !result ||
    !['ready', 'empty'].includes(result.status) ||
    !Array.isArray(result.items) ||
    typeof result.delivery_id !== 'string' ||
    (result.status === 'empty' && result.items.length > 0) ||
    result.items.some(
      (item) =>
        !item ||
        !Number.isInteger(item.position) ||
        item.position < 1 ||
        [
          'news_id',
          'recommendation_id',
          'title',
          'news_text',
          'interpretation',
          'recommendation',
        ].some((key) => typeof item[key as keyof typeof item] !== 'string') ||
        !Array.isArray(item.sources) ||
        item.sources.some(
          (source) =>
            typeof source.source_id !== 'string' ||
            typeof source.title !== 'string' ||
            typeof source.url !== 'string',
        ),
    )
  )
    throw new ApiError('INVALID_RESPONSE', 'Некорректный ответ сервера', 502);
  return result;
};
export const action = (body: ActionBody, operationId: string) =>
  request<{ request_id: string }>('/api/recommendation-actions', operationId, body);
export const feedback = (body: FeedbackBody, operationId: string) =>
  request<{ request_id: string }>('/api/feedback', operationId, body);
export const chat = (
  userId: string | number,
  query: string,
  operationId: string,
  signal?: AbortSignal,
) => request<{ text: string }>('/api/chat', operationId, { user_id: userId, query }, signal);
