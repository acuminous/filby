import * as exported from '../src/index.js';

function isConstant(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((entry) => typeof entry === 'string');
}

export const constants: Record<string, Record<string, string>> = Object.fromEntries(Object.entries(exported).filter(([, value]) => isConstant(value))) as Record<string, Record<string, string>>;
