import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
vi.mock('../src/api/endpoints', () => ({
  assignment: vi.fn(),
  action: vi.fn(),
  feedback: vi.fn(),
  chat: vi.fn(),
}));
vi.mock('../src/api/hooks', () => ({ useFeed: vi.fn(), usePush: vi.fn() }));
vi.mock('../src/telemetry/tracker', () => ({
  track: vi.fn(() => 'event-id'),
  startOp: vi.fn(),
  finishOp: vi.fn(),
  setStep: vi.fn(),
}));
vi.mock('../src/telemetry/visibility', () => ({ useExposure: vi.fn(() => ({ current: null })) }));
import { assignment, action, feedback } from '../src/api/endpoints';
import { useFeed, usePush } from '../src/api/hooks';
import { track, finishOp } from '../src/telemetry/tracker';
import { useExposure } from '../src/telemetry/visibility';
import { getIdentity, setIdentity } from '../src/telemetry/ids';
import { SessionProvider } from '../src/context/SessionContext';
import { CompanyLogin, CompanyContext } from '../src/pages/HomePage';
import { ToastProvider } from '../src/components/UI/Toast';
import { RecommendationActions } from '../src/components/Feed/RecommendationActions';
import { FeedList } from '../src/components/Feed/FeedList';
import { NotificationCard } from '../src/components/Notification/NotificationCard';
import { ReadinessSurvey, DecisionFollowup } from '../src/components/Feed/Surveys';
import { company, news, notification, readyFeed } from './fixtures';
import { FeedPage } from '../src/pages/FeedPage';

function Wrapper({ children }: { children: ReactNode }) {
  return (
    <MemoryRouter>
      <SessionProvider>
        <ToastProvider>{children}</ToastProvider>
      </SessionProvider>
    </MemoryRouter>
  );
}
function actions() {
  return render(
    <RecommendationActions
      item={news}
      deliveryId="delivery-server"
      onStudy={vi.fn()}
      onEligible={vi.fn()}
    />,
    { wrapper: Wrapper },
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  setIdentity({ ...getIdentity(), assignment: null, actor_kind: 'human', seed: null });
  vi.mocked(track).mockImplementation(() => 'event-id');
  vi.mocked(action).mockResolvedValue({ request_id: 'request-action' });
  vi.mocked(feedback).mockResolvedValue({ request_id: 'request-feedback' });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('real UI handlers', () => {
  it('tracks one entry from a click, disables while loading, and renders only known company fields', async () => {
    let resolve!: (value: typeof company) => void;
    vi.mocked(assignment).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render(
      <>
        <CompanyLogin />
        <CompanyContext />
      </>,
      { wrapper: Wrapper },
    );
    expect(track).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('company-login'));
    fireEvent.click(screen.getByTestId('company-login'));
    expect(screen.getByTestId('company-login')).toBeDisabled();
    expect(
      vi.mocked(track).mock.calls.filter(([name]) => name === 'account_entry_requested'),
    ).toHaveLength(1);
    await act(async () => resolve(company));
    expect(screen.getByTestId('company-context')).toHaveAttribute(
      'data-company-id',
      company.company_id,
    );
    expect(screen.getByTestId('company-context')).toHaveTextContent('Производство');
    expect(screen.getByTestId('company-context')).not.toHaveTextContent('Не указано');
    expect(finishOp).toHaveBeenCalledWith(expect.any(String), 'success', expect.any(Object));
  });
  it('shows a failed login and starts a fresh operation for an explicit retry', async () => {
    vi.mocked(assignment)
      .mockRejectedValueOnce(new Error('Ошибка входа'))
      .mockResolvedValueOnce(company);
    render(<CompanyLogin />, { wrapper: Wrapper });
    fireEvent.click(screen.getByTestId('company-login'));
    await screen.findByText('Ошибка входа');
    expect(screen.queryByTestId('company-context')).toBeNull();
    fireEvent.click(screen.getByTestId('company-login'));
    await waitFor(() => expect(assignment).toHaveBeenCalledTimes(2));
    expect(vi.mocked(assignment).mock.calls[0][0]).not.toBe(vi.mocked(assignment).mock.calls[1][0]);
  });
  it('does not emit E11 before the server confirms an action', async () => {
    let resolve!: (value: { request_id: string }) => void;
    vi.mocked(action).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    actions();
    fireEvent.click(screen.getByTestId('recommendation-save'));
    expect(track).not.toHaveBeenCalled();
    expect(screen.getByTestId('recommendation-save')).toBeDisabled();
    await act(async () => resolve({ request_id: 'confirmed' }));
    expect(track).toHaveBeenCalledWith(
      'recommendation_action',
      expect.objectContaining({
        action: 'save',
        news_id: news.news_id,
        recommendation_id: news.recommendation_id,
        status: 'success',
      }),
    );
    expect(screen.getByTestId('recommendation-save')).toHaveAttribute('aria-pressed', 'true');
  });
  it('keeps actions unchanged on HTTP failure and never emits E11', async () => {
    vi.mocked(action).mockRejectedValue(new Error('failed'));
    actions();
    fireEvent.click(screen.getByTestId('recommendation-save'));
    await screen.findByRole('alert');
    expect(track).not.toHaveBeenCalled();
    expect(screen.getByTestId('recommendation-save')).toHaveAttribute('aria-pressed', 'false');
  });
  it('emits copy only on clipboard success and never includes clipboard contents', async () => {
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error('permission denied'))
      .mockResolvedValueOnce(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    actions();
    fireEvent.click(screen.getByTestId('recommendation-copy'));
    await screen.findByRole('alert');
    expect(track).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('recommendation-copy'));
    await waitFor(() =>
      expect(track).toHaveBeenCalledWith(
        'recommendation_action',
        expect.objectContaining({ action: 'copy' }),
      ),
    );
    expect(JSON.stringify(vi.mocked(track).mock.calls)).not.toContain(news.recommendation);
    expect(action).not.toHaveBeenCalled();
  });
  it('requires an explicit rejection reason and supports intent withdrawal', async () => {
    actions();
    fireEvent.click(screen.getByTestId('recommendation-reject'));
    expect(action).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Причина отклонения'), {
      target: { value: 'wrong_geography' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Отклонить$/ }));
    await waitFor(() =>
      expect(action).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'reject', reason_code: 'wrong_geography' }),
        expect.any(String),
      ),
    );
    await waitFor(() => expect(screen.getByTestId('recommendation-apply')).toBeEnabled());
    fireEvent.click(screen.getByTestId('recommendation-apply'));
    await waitFor(() =>
      expect(screen.getByTestId('recommendation-apply')).toHaveTextContent('Отменить'),
    );
    fireEvent.click(screen.getByTestId('recommendation-apply'));
    await waitFor(() =>
      expect(track).toHaveBeenCalledWith(
        'recommendation_action',
        expect.objectContaining({ action: 'withdraw_intent' }),
      ),
    );
    expect(vi.mocked(track).mock.calls.every(([name]) => name === 'recommendation_action')).toBe(
      true,
    );
  });
});

describe('feed and notification commits', () => {
  const base = {
    isPending: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
    operationId: 'op',
  };
  it('emits E07 after usable DOM exists, with server IDs and positions', () => {
    vi.mocked(useFeed).mockReturnValue({ ...base, data: readyFeed } as unknown as ReturnType<
      typeof useFeed
    >);
    vi.mocked(track).mockImplementation((name) => {
      if (name === 'feed_rendered') expect(screen.getByTestId('feed-ready')).toBeInTheDocument();
      return 'event-id';
    });
    render(<FeedList onStudy={vi.fn()} onEligible={vi.fn()} onDelivery={vi.fn()} />);
    expect(screen.getByTestId('news-card')).toHaveAttribute('data-news-id', news.news_id);
    expect(screen.getByTestId('news-card')).toHaveAttribute('data-position', '7');
    expect(track).toHaveBeenCalledWith(
      'feed_rendered',
      expect.objectContaining({
        status: 'ready',
        items: [{ news_id: news.news_id, recommendation_id: news.recommendation_id, position: 7 }],
      }),
    );
  });
  it.each(['loading', 'empty', 'error'] as const)('renders only the %s state', (state) => {
    vi.mocked(useFeed).mockReturnValue({
      ...base,
      isPending: state === 'loading',
      isError: state === 'error',
      data: state === 'empty' ? { ...readyFeed, status: 'empty', items: [] } : undefined,
    } as unknown as ReturnType<typeof useFeed>);
    render(<FeedList onStudy={vi.fn()} onEligible={vi.fn()} onDelivery={vi.fn()} />);
    expect(screen.getByTestId(`feed-${state}`)).toBeInTheDocument();
    for (const other of ['loading', 'ready', 'empty', 'error'])
      if (other !== state) expect(screen.queryByTestId(`feed-${other}`)).toBeNull();
  });
  it('keeps an early details click with impression_event_id null and exact notification text', () => {
    vi.mocked(usePush).mockReturnValue({ ...base, data: notification } as unknown as ReturnType<
      typeof usePush
    >);
    render(<NotificationCard />, { wrapper: Wrapper });
    expect(screen.getByTestId('service-notification')).toHaveTextContent(notification.text!);
    fireEvent.click(screen.getByTestId('notification-details'));
    expect(track).toHaveBeenCalledWith(
      'notification_details_clicked',
      expect.objectContaining({
        impression_event_id: null,
        notification_id: notification.notification_id,
      }),
    );
  });
  it('does not enroll push_flag=false in impression measurement', () => {
    vi.mocked(usePush).mockReturnValue({
      ...base,
      data: { ...notification, push_flag: false },
    } as unknown as ReturnType<typeof usePush>);
    render(<NotificationCard />, { wrapper: Wrapper });
    expect(screen.getByTestId('service-notification')).toHaveTextContent(
      'Нет актуальных уведомлений',
    );
    expect(useExposure).toHaveBeenLastCalledWith(expect.any(Object), null);
    expect(screen.queryByTestId('notification-details')).toBeNull();
  });
});

describe('explicit feedback', () => {
  it('does not submit on skip and versions repeated answers under the same response_id', async () => {
    const first = render(
      <ReadinessSurvey deliveryId="delivery" recommendationId="recommendation" />,
      { wrapper: Wrapper },
    );
    fireEvent.click(screen.getByTestId('feedback-skip'));
    expect(feedback).not.toHaveBeenCalled();
    first.unmount();
    render(<ReadinessSurvey deliveryId="delivery" recommendationId="recommendation" />, {
      wrapper: Wrapper,
    });
    fireEvent.click(screen.getByRole('radio', { name: '4 из 5' }));
    fireEvent.click(screen.getByTestId('feedback-submit'));
    await waitFor(() => expect(feedback).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByTestId('feedback-submit')).toBeEnabled());
    fireEvent.click(screen.getByRole('radio', { name: '5 из 5' }));
    fireEvent.click(screen.getByTestId('feedback-submit'));
    await waitFor(() => expect(feedback).toHaveBeenCalledTimes(2));
    const a = vi.mocked(feedback).mock.calls[0][0],
      b = vi.mocked(feedback).mock.calls[1][0];
    expect(b.response_id).toBe(a.response_id);
    expect(b.version).toBe(a.version + 1);
    expect(b.event_id).not.toBe(a.event_id);
    expect(track).toHaveBeenCalledWith(
      'feedback_submitted',
      expect.objectContaining({ survey_type: 'recommendation' }),
      expect.any(String),
    );
  });
  it('records B decision feedback only after a completed explicit submit', async () => {
    render(<DecisionFollowup deliveryId="delivery" recommendationId="rec" />, { wrapper: Wrapper });
    expect(feedback).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Решение принято'), { target: { value: 'yes' } });
    fireEvent.change(screen.getByLabelText('Рекомендация помогла'), { target: { value: 'yes' } });
    fireEvent.click(
      within(screen.getByTestId('decision-usefulness')).getByRole('radio', { name: '5 из 5' }),
    );
    fireEvent.change(screen.getByLabelText('Тип решения'), { target: { value: 'plan' } });
    fireEvent.change(screen.getByTestId('decision-summary'), {
      target: { value: 'Включили проверку договора в план' },
    });
    fireEvent.change(screen.getByLabelText('Дата и время решения'), {
      target: { value: '2026-10-26T15:00' },
    });
    fireEvent.click(screen.getByTestId('decision-submit'));
    await waitFor(() =>
      expect(feedback).toHaveBeenCalledWith(
        expect.objectContaining({
          survey_type: 'decision_followup',
          answers: expect.objectContaining({
            decision_taken: true,
            helped_by_service: true,
            usefulness: 5,
            decision_type: 'plan',
          }),
        }),
        expect.any(String),
      ),
    );
  });
});

describe('validated seed and selected survey target', () => {
  it.each([
    ['42', 42],
    [null, null],
  ] as const)('uses parsed seed %s in E01', async (seed, expected) => {
    setIdentity({ ...getIdentity(), actor_kind: 'agent', seed });
    vi.mocked(assignment).mockResolvedValue(company);
    render(<CompanyLogin />, { wrapper: Wrapper });
    fireEvent.click(screen.getByTestId('company-login'));
    await waitFor(() => expect(assignment).toHaveBeenCalled());
    expect(track).toHaveBeenCalledWith(
      'account_entry_requested',
      expect.objectContaining({ assignment_seed: expected }),
    );
  });
  it.each(['', ' ', 'x', '1.5', 'Infinity', '9007199254740992'])(
    'blocks invalid seed %j before assignment or E01',
    async (seed) => {
      setIdentity({ ...getIdentity(), actor_kind: 'agent', seed });
      render(<CompanyLogin />, { wrapper: Wrapper });
      fireEvent.click(screen.getByTestId('company-login'));
      expect(await screen.findByText(/Параметр seed должен/)).toBeInTheDocument();
      expect(assignment).not.toHaveBeenCalled();
      expect(track).not.toHaveBeenCalled();
    },
  );
  it('selects A then B, submits for B and resets both survey targets on a new delivery', async () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
    setIdentity({ ...getIdentity(), assignment: company });
    const second = {
      ...news,
      news_id: 'news-B',
      recommendation_id: 'rec-B',
      title: 'Рекомендация B',
      position: 8,
    };
    const data = { ...readyFeed, items: [news, second] };
    const query = {
      isPending: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
      operationId: 'op',
      data,
    };
    vi.mocked(useFeed).mockReturnValue(query as unknown as ReturnType<typeof useFeed>);
    const view = render(<FeedPage />, { wrapper: Wrapper });
    const cards = screen.getAllByTestId('news-card');
    fireEvent.click(within(cards[0]).getByTestId('recommendation-expand'));
    expect(screen.getByTestId('readiness-survey')).toHaveTextContent(news.title);
    fireEvent.click(within(cards[1]).getByTestId('recommendation-expand'));
    expect(screen.getByTestId('readiness-survey')).toHaveTextContent(second.title);
    fireEvent.click(screen.getByRole('radio', { name: '5 из 5' }));
    fireEvent.click(screen.getByTestId('feedback-submit'));
    await waitFor(() =>
      expect(feedback).toHaveBeenCalledWith(
        expect.objectContaining({
          delivery_id: data.delivery_id,
          recommendation_id: second.recommendation_id,
        }),
        expect.any(String),
      ),
    );
    fireEvent.click(within(cards[0]).getByTestId('recommendation-save'));
    await screen.findByTestId('decision-followup');
    vi.mocked(useFeed).mockReturnValue({
      ...query,
      data: { ...data, delivery_id: 'delivery-new' },
    } as unknown as ReturnType<typeof useFeed>);
    view.rerender(<FeedPage />);
    expect(screen.queryByTestId('readiness-survey')).toBeNull();
    expect(screen.queryByTestId('decision-followup')).toBeNull();
    fireEvent.click(
      within(screen.getAllByTestId('news-card')[1]).getByTestId('recommendation-expand'),
    );
    expect(screen.getByTestId('feedback-submit')).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: '4 из 5' }));
    fireEvent.click(screen.getByTestId('feedback-submit'));
    await waitFor(() =>
      expect(feedback).toHaveBeenLastCalledWith(
        expect.objectContaining({
          delivery_id: 'delivery-new',
          recommendation_id: second.recommendation_id,
        }),
        expect.any(String),
      ),
    );
  });
});
