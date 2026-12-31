const SELECT = /^\s*(?:select|with)\b/i;
const TOKEN = /--[^\n]*|\/\*[\s\S]*?\*\/|(?<![\w$])e'(?:[^'\\]|\\[\s\S]|'')*'|'(?:[^']|'')*'|"(?:[^"]|"")*"|(?<![\w$])\$([a-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$[\s\S]*?\$\1\$|(?<![\w$]|\.\s*)(fby_change_set_id)(?![\w$])|([()])/gi;
const ARGUMENT = 'p_fby_change_set_id';

export function toFunctionBody(projection, query) {
  if (query.includes(';')) throw new Error(`${projection} query must be a single SELECT, so it cannot contain a semicolon`);
  if (!SELECT.test(query)) throw new Error(`${projection} query must be a single SELECT, so it must begin with SELECT or WITH`);
  let depth = 0;
  const body = query.replace(TOKEN, (token, _tag, reference, bracket) => {
    if (bracket === '(') depth += 1;
    if (bracket === ')') depth -= 1;
    if (depth < 0) throw new Error(`${projection} query must be a single SELECT, so it cannot close a bracket it did not open`);
    return reference ? ARGUMENT : token;
  });
  if (depth > 0) throw new Error(`${projection} query must be a single SELECT, so it cannot leave a bracket open`);
  return body;
}
