type Operator = { word: 'AND' | 'OR'; index: number };

const WORD = /^(AND|OR|BETWEEN|CASE|END)\b/i;

export function conditions(expression: string): string[] {
  if (expression.includes('\n')) return expression.split('\n');
  const found = operators(expression);
  const lowest = found.some(({ word }) => word === 'OR') ? 'OR' : 'AND';
  const starts = [0, ...found.filter(({ word }) => word === lowest).map(({ index }) => index)];
  return starts.map((start, position) => expression.slice(start, starts[position + 1]).trim());
}

function operators(expression: string) {
  const found: Operator[] = [];
  let depth = 0;
  let between = false;
  for (let index = 0; index < expression.length; index++) {
    const char = expression[index];
    if (char === "'" || char === '"') index = closing(expression, index);
    else if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (!/\w/.test(expression[index - 1] ?? ' ')) {
      const word = expression.slice(index).match(WORD)?.[1]?.toUpperCase();
      if (!word) continue;
      index += word.length - 1;
      if (word === 'CASE') depth++;
      else if (word === 'END') depth--;
      else if (depth > 0) continue;
      else if (word === 'BETWEEN') between = true;
      else if (word === 'AND' && between) between = false;
      else found.push({ word: word as Operator['word'], index: index - word.length + 1 });
    }
  }
  return found;
}

function closing(expression: string, opening: number) {
  const quote = expression[opening];
  for (let index = opening + 1; index < expression.length; index++) {
    if (expression[index] !== quote) continue;
    if (expression[index + 1] !== quote) return index;
    index++;
  }
  return expression.length;
}
