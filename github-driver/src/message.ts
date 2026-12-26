import type { User } from '@filby/driver-interface';

export type Message = {
  title: string;
  comment: string;
  authored?: string;
  approved?: string;
  draft?: string;
};

const trailer = /^([A-Za-z][A-Za-z-]*):\s+(\S.*)$/;
const read: Record<string, 'authored' | 'approved' | 'draft'> = { 'authored-by': 'authored', 'approved-by': 'approved', draft: 'draft' };

export function parseMessage(message: string): Message {
  const [first = '', ...rest] = message.replace(/\r\n/g, '\n').split('\n');
  const paragraphs = rest.join('\n').trim().split(/\n{2,}/);
  const last = (paragraphs.at(-1) ?? '').split('\n');
  const found: Pick<Message, 'authored' | 'approved' | 'draft'> = {};
  if (last.every((line) => trailer.test(line))) {
    const kept = last.filter((line) => {
      const [, key = '', value = ''] = line.match(trailer) ?? [];
      const name = read[key.toLowerCase()];
      if (name === undefined) return true;
      found[name] ??= value.trim();
      return false;
    });
    paragraphs.splice(-1, 1, ...(kept.length > 0 ? [kept.join('\n')] : []));
  }
  return { title: first.trim(), comment: paragraphs.join('\n\n').trim(), ...found };
}

export function fromTrailer(value: string): User {
  const [, name = '', address] = value.match(/^(.*?)\s*<([^>]+)>$/) ?? [];
  if (address === undefined) return { id: value, name: value };
  const [, id, login] = address.match(/^(\d+)\+(.+)@users\.noreply\.github\.com$/) ?? [];
  if (id !== undefined && login !== undefined) return { id, name: name || login, link: `https://github.com/${login}` };
  return { id: address, name: name || address };
}

export function pullNumber(link: string | undefined, repository: string): number | undefined {
  const [, number] = link?.match(new RegExp(`^https://github\\.com/${repository.replace(/[.]/g, '\\.')}/pull/(\\d+)$`, 'i')) ?? [];
  return number === undefined ? undefined : Number(number);
}

export function isLink(value: string | undefined): value is string {
  return value !== undefined && URL.canParse(value) && /^https?:$/.test(new URL(value).protocol);
}
