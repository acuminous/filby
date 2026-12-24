import type { Capabilities, Refusal, User } from '@filby/driver-interface';

import { basePath } from '../base';
import { getJson, post } from './http';

export type { Capabilities, Refusal, User };

export type AwaitingCode = { status: 'AWAITING_CODE'; attempt: string; code: string; link: string; expiresAt: string; retryAfterSeconds: number };

export type Step = { status: 'SIGNED_IN'; user: User } | AwaitingCode | { status: 'AWAITING_RETURN'; attempt: string; link: string };

export type Answer<Value> = { ok: true; value: Value } | { ok: false; refusal: Refusal };

export type Credentials = { userName: string; password: string } | { returnTo: string } | Record<string, never>;

export function getCapabilities(driver: string) {
  return getJson<Capabilities>(driverUrl(driver, '/capabilities'));
}

export async function getUser(driver: string) {
  const answer = await getJson<Answer<User>>(driverUrl(driver, '/user'));
  return answer.ok ? answer.value : null;
}

export async function signIn(driver: string, credentials: Credentials = {}): Promise<Answer<Step>> {
  return (await post(driverUrl(driver, '/sign-in'), credentials)).json();
}

export async function continueSignIn(driver: string, attempt: string, returned?: Record<string, string>): Promise<Answer<Step>> {
  return (await post(driverUrl(driver, '/sign-in/continue'), { attempt, ...(returned && { returned }) })).json();
}

export async function signOut(driver: string) {
  await post(driverUrl(driver, '/sign-out'));
}

function driverUrl(driver: string, path: string) {
  return `${basePath()}/drivers/${encodeURIComponent(driver)}${path}`;
}
