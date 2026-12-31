const SELECT = /^\s*(?:select|with)\b/i;
const CHANGE_SET_ID = /--[^\n]*|\/\*[\s\S]*?\*\/|(?<![\w$])e'(?:[^'\\]|\\[\s\S]|'')*'|'(?:[^']|'')*'|"(?:[^"]|"")*"|(?<![\w$])\$([a-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$[\s\S]*?\$\1\$|(?<![\w$]|\.\s*)(fby_change_set_id)(?![\w$])/gi;
const ARGUMENT = 'p_fby_change_set_id';

export function toFunctionBody(projection, query) {
  if (query.includes(';')) throw new Error(`${projection} query must be a single SELECT, so it cannot contain a semicolon`);
  if (!SELECT.test(query)) throw new Error(`${projection} query must be a single SELECT, so it must begin with SELECT or WITH`);
  return query.replace(CHANGE_SET_ID, (skipped, _tag, reference) => (reference ? ARGUMENT : skipped));
}
