import type { Refusal, RefusalReason } from '@filby/driver-interface';

export type Refused = { ok: false; refusal: Refusal };

export function refuse(reason: RefusalReason, message: string, link?: string): Refused {
  return { ok: false, refusal: { reason, message, ...(link !== undefined && { link }) } };
}

export function answer<Value>(value: Value): { ok: true; value: Value } {
  return { ok: true, value };
}
