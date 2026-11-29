// The UI's server puts a base element in the page that names the path the UI is mounted under. Without one, as in tests, the UI is at the root.
export function basePath() {
  const href = document.querySelector('base[href]')?.getAttribute('href');
  return href ? new URL(href, location.href).pathname.replace(/\/+$/, '') : '';
}
