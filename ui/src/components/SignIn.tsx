import { useSignal } from '@preact/signals';
import { CircleAlert, CircleUser, LogIn, LogOut, X } from 'lucide-preact';
import { useLocation } from 'preact-iso';
import { useEffect, useLayoutEffect } from 'preact/hooks';

import { type Answer, type AwaitingCode, type Capabilities, type Step, continueSignIn, signIn, signOut } from '../api/drivers';
import { basePath } from '../base';
import { toApiError } from '../hooks';
import { homePath, releasesIn } from '../routes';
import { rowsAtStake, signingOut } from '../screens/workbook/store';
import { type DriverSession, clearSignInRequest, closeSignIn, openSignIn, setUser, signInClosed, signInRequested, useDrivers } from '../session';
import { SIGN_IN_TEXT as TEXT } from '../signInText';
import type { Server } from '../types';
import { Ask, type Asking } from './Ask';
import { CopyButton } from './CopyButton';

const RETURN_PARAMETER = 'fby_sign_in';
const WEB_ADDRESS = /^https?:\/\//i;

type Problem = { message: string; link?: string };

type Ready = Extract<DriverSession['state'], { status: 'ready' }>;

function usePrompts(servers: Server[]) {
  return useDrivers(servers).filter(({ state }) => state.status === 'error' || (state.status === 'ready' && !state.user));
}

export function SignInBanner({ servers }: { servers: Server[] }) {
  const prompts = usePrompts(servers);
  const { path } = useLocation();
  const releases = releasesIn(path);
  useLayoutEffect(() => {
    if (releases) openSignIn();
  }, [releases, path]);
  if (prompts.length === 0 || signInClosed()) return null;
  return (
    <section class="sign-in-banner" aria-label={TEXT.banner}>
      {prompts.map(({ id, state }) => (state.status === 'ready' ? <Prompt key={id} id={id} capabilities={state.capabilities} /> : state.status === 'error' && <Trouble key={id} problem={{ message: state.error.message }} />))}
      <button type="button" class="close" aria-label={TEXT.close} onClick={closeSignIn}>
        <X size={16} aria-hidden="true" />
      </button>
    </section>
  );
}

export function SignInAgain({ servers }: { servers: Server[] }) {
  if (usePrompts(servers).length === 0 || !signInClosed()) return null;
  return (
    <button type="button" class="sign-in" onClick={openSignIn}>
      <LogIn size={18} aria-hidden="true" />
      {TEXT.banner}
    </button>
  );
}

export function useAccounts(servers: Server[]) {
  return useDrivers(servers).flatMap(({ id, state }) => (state.status === 'ready' && state.user ? [{ id, state: state as Ready & { user: NonNullable<Ready['user']> } }] : []));
}

export function Account({ id, state, several }: { id: string; state: Ready & { user: NonNullable<Ready['user']> }; several: boolean }) {
  const { user, capabilities } = state;
  const asking = useSignal<Asking | undefined>(undefined);
  const problem = useSignal<Problem | undefined>(undefined);
  const go = async () => {
    problem.value = undefined;
    try {
      await signingOut(id, user.id, () => signOut(id));
      setUser(id, null);
    } catch (err) {
      problem.value = { message: toApiError(err).message };
    }
  };
  const leave = async () => {
    const rows = await rowsAtStake(id, user.id);
    if (rows === 0) return go();
    asking.value = { heading: TEXT.signOut, line: TEXT.losing(rows), verb: TEXT.signOut, act: go };
  };
  return (
    <fieldset class="account" aria-label={`${TEXT.signedIn}${several ? `, ${capabilities.name}` : ''}`}>
      <CircleUser size={18} aria-hidden="true" />
      <div class="who">
        {user.link && WEB_ADDRESS.test(user.link) ? (
          <a href={user.link} target="_blank" rel="noreferrer">
            {user.name}
          </a>
        ) : (
          <span>{user.name}</span>
        )}
        {several && <small>{capabilities.name}</small>}
        <button type="button" class="sign-out" onClick={leave}>
          <LogOut size={14} aria-hidden="true" />
          {TEXT.signOut}
        </button>
        {problem.value && <Trouble problem={problem.value} />}
      </div>
      {asking.value && <Ask asking={asking.value} onDone={() => (asking.value = undefined)} />}
    </fieldset>
  );
}

function Prompt({ id, capabilities }: { id: string; capabilities: Capabilities }) {
  const { route } = useLocation();
  const open = useSignal(false);
  const busy = useSignal(false);
  const awaiting = useSignal<AwaitingCode | undefined>(undefined);
  const problem = useSignal<Problem | undefined>(undefined);

  const follow = (answer: Answer<Step>) => {
    if (!answer.ok) {
      awaiting.value = undefined;
      problem.value = answer.refusal;
    } else if (answer.value.status === 'SIGNED_IN') {
      setUser(id, answer.value.user);
    } else if (answer.value.status === 'AWAITING_CODE') {
      awaiting.value = answer.value;
    } else if (WEB_ADDRESS.test(answer.value.link)) {
      leaveFor(id, answer.value.attempt, answer.value.link);
    } else {
      problem.value = { message: TEXT.noAddress };
    }
  };

  const attempt = async (request: () => Promise<Answer<Step>>) => {
    busy.value = true;
    problem.value = undefined;
    try {
      follow(await request());
    } catch (err) {
      awaiting.value = undefined;
      problem.value = { message: toApiError(err).message };
    } finally {
      busy.value = false;
    }
  };

  const start = () => {
    if (capabilities.signIn === 'PASSWORD') open.value = true;
    else if (capabilities.signIn === 'DEVICE') attempt(() => signIn(id));
    else attempt(() => signIn(id, { returnTo: new URL(`${homePath()}?${RETURN_PARAMETER}=${encodeURIComponent(id)}`, location.origin).href }));
  };

  const cancel = () => {
    open.value = false;
    awaiting.value = undefined;
    problem.value = undefined;
  };

  const asked = signInRequested(id);
  useEffect(() => {
    if (!asked) return;
    clearSignInRequest();
    if (!open.value && !awaiting.value && !busy.value) start();
  }, [asked]);

  useEffect(() => {
    const returned = new URLSearchParams(location.search);
    if (returned.get(RETURN_PARAMETER) !== id) return;
    const pending = takePending(id);
    returned.delete(RETURN_PARAMETER);
    route(pending?.from ?? homePath(), true);
    if (pending) attempt(() => continueSignIn(id, pending.attempt, Object.fromEntries(returned)));
  }, [id]);

  useEffect(() => {
    const step = awaiting.value;
    if (!step) return;
    let stopped = false;
    const timer = setTimeout(() => {
      if (Date.now() >= Date.parse(step.expiresAt)) {
        awaiting.value = undefined;
        problem.value = { message: TEXT.expired };
        return;
      }
      continueSignIn(id, step.attempt).then(
        (answer) => {
          if (!stopped) follow(answer);
        },
        (err) => {
          if (stopped) return;
          awaiting.value = undefined;
          problem.value = { message: toApiError(err).message };
        },
      );
    }, step.retryAfterSeconds * 1000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [awaiting.value]);

  return (
    <div class="prompt">
      {!open.value && !awaiting.value && (
        <button type="button" class="btn btn-sm btn-primary" disabled={busy.value} onClick={start}>
          <LogIn size={16} aria-hidden="true" />
          {TEXT.signInTo(capabilities.name)}
        </button>
      )}
      {open.value && <PasswordForm system={capabilities.name} busy={busy.value} onSubmit={(userName, password) => attempt(() => signIn(id, { userName, password }))} onCancel={cancel} />}
      {awaiting.value && <Code system={capabilities.name} step={awaiting.value} onCancel={cancel} />}
      {problem.value && <Trouble problem={problem.value} />}
    </div>
  );
}

function PasswordForm({ system, busy, onSubmit, onCancel }: { system: string; busy: boolean; onSubmit: (userName: string, password: string) => void; onCancel: () => void }) {
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const password = form.elements.namedItem('password') as HTMLInputElement;
    onSubmit((form.elements.namedItem('userName') as HTMLInputElement).value, password.value);
    password.value = '';
  };
  return (
    <form aria-label={TEXT.signInTo(system)} onSubmit={submit}>
      <strong>{system}</strong>
      <input class="input input-sm" type="text" name="userName" aria-label={TEXT.userName} placeholder={TEXT.userName} autocomplete="username" autocapitalize="none" spellcheck={false} required />
      <input class="input input-sm" type="password" name="password" aria-label={TEXT.password} placeholder={TEXT.password} autocomplete="current-password" required />
      <button type="submit" class="btn btn-sm btn-primary" disabled={busy}>
        {TEXT.submit}
      </button>
      <button type="button" class="btn btn-sm btn-ghost" onClick={onCancel}>
        {TEXT.cancel}
      </button>
    </form>
  );
}

function Code({ system, step, onCancel }: { system: string; step: AwaitingCode; onCancel: () => void }) {
  return (
    <fieldset class="code" aria-label={TEXT.signInTo(system)}>
      <strong>{system}</strong>
      <span>{TEXT.enterCode}</span>
      <code>{step.code}</code>
      <CopyButton text={step.code} label={TEXT.copyCode} />
      <span>{TEXT.codeAt}</span>
      {WEB_ADDRESS.test(step.link) ? (
        <a href={step.link} target="_blank" rel="noreferrer">
          {step.link}
        </a>
      ) : (
        <span>{step.link}</span>
      )}
      <button type="button" class="btn btn-sm btn-ghost" onClick={onCancel}>
        {TEXT.cancel}
      </button>
    </fieldset>
  );
}

function Trouble({ problem }: { problem: Problem }) {
  return (
    <p class="trouble" role="alert">
      <CircleAlert size={16} aria-hidden="true" />
      <span>{problem.message}</span>
      {problem.link && WEB_ADDRESS.test(problem.link) && (
        <a href={problem.link} target="_blank" rel="noreferrer">
          {TEXT.help}
        </a>
      )}
    </p>
  );
}

function leaveFor(id: string, attempt: string, link: string) {
  sessionStorage.setItem(pendingKey(id), JSON.stringify({ attempt, from: `${location.pathname}${location.search}` }));
  location.assign(link);
}

function takePending(id: string): { attempt: string; from: string } | undefined {
  const stored = sessionStorage.getItem(pendingKey(id));
  sessionStorage.removeItem(pendingKey(id));
  try {
    const { attempt, from } = JSON.parse(stored ?? 'null') ?? {};
    return typeof attempt === 'string' && typeof from === 'string' && from.startsWith(`${basePath()}/`) ? { attempt, from } : undefined;
  } catch {
    return undefined;
  }
}

function pendingKey(id: string) {
  return `filby-ui:sign-in:${basePath()}:${id}`;
}
