import type { Driver, Result, SignInStep, User } from '@filby/driver-interface';

export type Method = 'PASSWORD' | 'DEVICE' | 'REDIRECT';
export type DriverCall = { operation: string; request: unknown };
export type StubDriver = Driver & { calls: DriverCall[]; approve(): void; forget(): void };

export const ADA: User = { id: 'ada', name: 'Ada Okafor' };
export const PASSWORD = 'correct horse';
export const CODE = 'WDJB-MJHT';
export const DEVICE_LINK = 'https://repository.example.com/device';
export const AUTHORIZE_LINK = 'https://repository.example.com/authorize';
export const REJECTION = { reason: 'CREDENTIALS_REJECTED', message: 'The user name or the password is wrong', link: 'https://repository.example.com/help' } as const;

export function stubDriver(interfaceVersion: string, method: Method = 'PASSWORD', name = 'Example Repository', expiresAt = '2026-07-01T01:15:00.000Z'): StubDriver {
  const calls: DriverCall[] = [];
  const sessions = new Set<string>();
  const attempts = new Set<string>();
  let approved = false;
  let sequence = 0;

  const called = <Request, Answer>(operation: string, answer: (request: Request) => Answer) => {
    return async (request: Request) => {
      calls.push({ operation, request });
      return answer(request);
    };
  };

  const signedIn = (): Result<SignInStep> => {
    const session = `session ${++sequence};=`;
    sessions.add(session);
    return { ok: true, value: { status: 'SIGNED_IN', session, user: ADA } };
  };

  const attempt = () => {
    const started = `attempt-${++sequence}`;
    attempts.add(started);
    return started;
  };

  const unused = (operation: string) => async () => {
    throw new Error(`The stub driver does not support ${operation}`);
  };

  return {
    calls,
    approve: () => {
      approved = true;
    },
    forget: () => sessions.clear(),
    interfaceVersion,
    capabilities: async () => ({ name, signIn: method, mergesOnApproval: false }),
    signIn: called('signIn', (request): Result<SignInStep> => {
      if (request.method !== method) return { ok: false, refusal: { reason: 'OTHER', message: `Sign in to ${name} by ${method}` } };
      if (request.method === 'DEVICE') return { ok: true, value: { status: 'AWAITING_CODE', attempt: attempt(), code: CODE, link: DEVICE_LINK, expiresAt, retryAfterSeconds: 5 } };
      if (request.method === 'REDIRECT') return { ok: true, value: { status: 'AWAITING_RETURN', attempt: attempt(), link: `${AUTHORIZE_LINK}?return=${encodeURIComponent(request.returnTo)}` } };
      return request.userName === ADA.id && request.password === PASSWORD ? signedIn() : { ok: false, refusal: REJECTION };
    }),
    continueSignIn: called('continueSignIn', (request): Result<SignInStep> => {
      if (!attempts.has(request.attempt)) return { ok: false, refusal: { reason: 'NOT_FOUND', message: 'There is no such sign-in' } };
      if (method === 'DEVICE' && !approved) return { ok: true, value: { status: 'AWAITING_CODE', attempt: request.attempt, code: CODE, link: DEVICE_LINK, expiresAt, retryAfterSeconds: 5 } };
      if (method === 'REDIRECT' && request.returned?.code !== 'granted') return { ok: false, refusal: { reason: 'CREDENTIALS_REJECTED', message: 'The sign-in was declined' } };
      attempts.delete(request.attempt);
      return signedIn();
    }),
    signOut: called('signOut', ({ session }) => {
      sessions.delete(session);
    }),
    whoAmI: called('whoAmI', ({ session }): Result<User> => (session !== undefined && sessions.has(session) ? { ok: true, value: ADA } : { ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Nobody is signed in' } })),
    access: called('access', ({ session }) => (session !== undefined && sessions.has(session) ? ['READ_CHANGES', 'READ_DRAFTS'] : ['READ_CHANGES'])),
    branch: unused('branch'),
    getPackageVersion: unused('getPackageVersion'),
    waiting: unused('waiting'),
    listDrafts: unused('listDrafts'),
    getDraft: unused('getDraft'),
    proposeDraft: unused('proposeDraft'),
    approveDraft: unused('approveDraft'),
    mergeDraft: unused('mergeDraft'),
    withdrawDraft: unused('withdrawDraft'),
    listChanges: unused('listChanges'),
    listReleases: unused('listReleases'),
    proposeRelease: unused('proposeRelease'),
    approveRelease: unused('approveRelease'),
    mergeRelease: unused('mergeRelease'),
    withdrawRelease: unused('withdrawRelease'),
    getOrigin: unused('getOrigin'),
  };
}
