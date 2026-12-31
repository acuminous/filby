export function changeSetFor(entity: string, date: string) {
  return ['- operation: ADD_CHANGE_SET', `  description: ${entity} changes`, `  effective: ${date}T00:00:00Z`, '  changes:', `    - entity: ${entity}@1`, '      action: SET', '      data:', '        - code: MERGED', ''].join('\n');
}
