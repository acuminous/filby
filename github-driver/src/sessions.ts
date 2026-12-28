import type { SessionRecord, User } from '@filby/driver-interface';
import type { Tokens } from './types.js';

export type Held = {
  user: User;
  tokens: Tokens;
};

export type Attempt = {
  deviceCode: string;
  code: string;
  link: string;
  expiresAt: number;
  interval: number;
};

const ATTEMPT_KEPT_FOR = 60_000;

export function sessionKey(id: string): string {
  return `session:${id}`;
}

export function attemptKey(id: string): string {
  return `attempt:${id}`;
}

function expiring(value: unknown, expiresAt: number | undefined): SessionRecord {
  return { value: JSON.stringify(value), ...(expiresAt !== undefined && { expiresAt: new Date(expiresAt).toISOString() }) };
}

export function sessionRecord(held: Held): SessionRecord {
  return expiring(held, held.tokens.refreshExpiresAt);
}

export function heldIn(record: SessionRecord): Held {
  return JSON.parse(record.value) as Held;
}

export function attemptRecord(attempt: Attempt): SessionRecord {
  return expiring(attempt, attempt.expiresAt + ATTEMPT_KEPT_FOR);
}

export function attemptIn(record: SessionRecord): Attempt {
  return JSON.parse(record.value) as Attempt;
}
