export function carriedFields({ fields, selection, aliases, fields_since, on = [] }) {
  if (!selection) return fields.filter(({ name }) => !on.some((join) => join.field === name));
  return selection.map((field, index) => ({ ...fields.find(({ name }) => name === field), name: aliases[index], since: fields_since?.[index] ?? null }));
}
