import path from 'node:path';

import { compileTemplate } from './compile-template.js';
import { frameChunks } from './frames.js';

const [begin, operation, insertFrame, checkReferences, end] = ['begin', 'operation', 'insert-frame', 'check-references', 'end'].map((name) => compileTemplate(import.meta.dirname, `${name}.hbs`));

export function* renderStatements({ filename, directory }, script) {
  const options = { data: { filename: path.basename(filename), directory, migration: filename } };
  yield begin({}, options);
  for (const instruction of script) {
    yield operation(instruction, options);
    for (const frame of instruction.frames ?? []) yield* frameStatements(frame, options);
    if (instruction.operation === 'ADD_CHANGE_SET') yield checkReferences({}, options);
  }
  yield end({}, options);
}

function* frameStatements(frame, options) {
  let chunks = [];
  for (const chunk of frameChunks(frame, { directory: options.data.directory, filename: options.data.migration })) {
    if (chunks.length > 0) yield insertFrame({ ...frame, chunks }, options);
    chunks = [chunk];
  }
  yield insertFrame({ ...frame, chunks, last: true }, options);
}
