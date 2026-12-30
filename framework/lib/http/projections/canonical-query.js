const SINGLE = ['fby_at', 'fby_change_set_id', 'fby_format', 'fby_page', 'fby_page_size'];

function canonicalQuery(searchParams) {
  const entries = [...searchParams].sort(([name, value], [otherName, otherValue]) => compare(name, otherName) || (SINGLE.includes(name) ? 0 : compare(value, otherValue)));
  const unique = entries.filter(([name, value], index) => SINGLE.includes(name) || name !== entries[index - 1]?.[0] || value !== entries[index - 1]?.[1]);
  return new URLSearchParams(unique).toString();
}

function compare(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

export { canonicalQuery };
