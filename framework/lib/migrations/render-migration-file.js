import fs from 'node:fs';
import path from 'node:path';

import { renderMigration } from './render-migration.js';

/**
 * @param {string} directory
 * @param {string} filename
 * @param {{ csv?: { rowLimit?: number, byteLimit?: number } }} [options]
 * @returns {string}
 */
export function renderMigrationFile(directory, filename, options) {
  return renderMigration({ directory, filename, script: fs.readFileSync(path.join(directory, filename), 'utf8') }, options);
}
