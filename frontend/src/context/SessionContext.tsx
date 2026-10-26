import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { assignment } from '../api/endpoints';
import { ApiError, operationStatus } from '../api/client';
import {
  getIdentity,
  setIdentity,
  touchSession,
  uuid,
  readStorage,
  writeStorage,
  parseAssignmentSeed,
  type Identity,
} from '../telemetry/ids';
import { finishOp, startOp, track } from '../telemetry/tracker';

type Session = {
  identity: Identity;
  login: () => Promise<void>;
  logout: () => void;
  loading: boolean;
  error: string | null;
  legacyUserId: string;
  setLegacyUserId: (value: string) => void;
  dev: boolean;
};
const Context = createContext<Session | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const [identity, updateIdentity] = useState(getIdentity);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const [legacyUserId, changeLegacy] = useState(() =>
    String(readStorage<string>('alpha.legacy-user', '1')),
  );
  const [dev] = useState(() => new URLSearchParams(location.search).get('dev') === '1');
  const login = useCallback(async () => {
    if (busy.current) return;
    touchSession();
    let seed: number | null;
    try {
      seed = parseAssignmentSeed(getIdentity().seed);
    } catch (cause) {
      setError((cause as Error).message);
      return;
    }
    const next = { ...getIdentity(), journey_id: uuid(), assignment: null };
    setIdentity(next);
    updateIdentity(next);
    busy.current = true;
    setLoading(true);
    setError(null);
    const opId = uuid();
    track('account_entry_requested', {
      operation_id: opId,
      assignment_mode: next.requested_company_id ? 'fixed' : 'random',
      requested_company_id: next.requested_company_id,
      assignment_seed: seed,
    });
    startOp('account_entry', opId);
    const controller = new AbortController();
    pending.current = controller;
    try {
      const result = await assignment(opId, controller.signal);
      if (!result.assignment_id || result.company_id == null || !result.display_profile)
        throw new ApiError('INVALID_RESPONSE', 'Некорректный ответ сервера', 502);
      const resolved = { ...getIdentity(), assignment: result };
      setIdentity(resolved);
      updateIdentity(resolved);
      // Completion follows the React commit that makes company-context usable.
      pendingOp.current = {
        id: opId,
        status: 'success',
        details: { request_id: result.request_id },
      };
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Сервис недоступен, попробуйте позже');
      pendingOp.current = {
        id: opId,
        status: operationStatus(cause),
        details: {
          error_code: cause instanceof ApiError ? cause.code : 'UI_ERROR',
          request_id: cause instanceof ApiError ? cause.requestId : null,
        },
      };
    } finally {
      busy.current = false;
      pending.current = null;
      setLoading(false);
    }
  }, []);
  const pendingOp = useRef<{ id: string; status: string; details: Record<string, unknown> } | null>(
    null,
  );
  useEffect(() => {
    if (!loading && pendingOp.current) {
      finishOp(pendingOp.current.id, pendingOp.current.status, pendingOp.current.details);
      pendingOp.current = null;
    }
  }, [identity, loading, error]);
  const logout = useCallback(() => {
    pending.current?.abort();
    const next = { ...getIdentity(), assignment: null, journey_id: uuid() };
    setIdentity(next);
    updateIdentity(next);
    setError(null);
  }, []);
  useEffect(() => {
    let lastTouch = 0;
    const activity = () => {
      if (Date.now() - lastTouch > 1000) {
        touchSession();
        lastTouch = Date.now();
      }
    };
    const expire = () => {
      pending.current?.abort();
      updateIdentity(getIdentity());
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((name) =>
      window.addEventListener(name, activity, { passive: true, capture: true }),
    );
    window.addEventListener('alpha-session-expired', expire);
    return () => {
      events.forEach((name) => window.removeEventListener(name, activity, true));
      window.removeEventListener('alpha-session-expired', expire);
      pending.current?.abort();
    };
  }, []);
  return (
    <Context.Provider
      value={{
        identity,
        login,
        logout,
        loading,
        error,
        legacyUserId,
        setLegacyUserId: (value) => {
          changeLegacy(value);
          writeStorage('alpha.legacy-user', value);
        },
        dev,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useSession() {
  const session = useContext(Context);
  if (!session) throw new Error('SessionProvider is required');
  return session;
}
