import path from 'node:path';

import { compileTemplate } from './compile-template.js';
import { frameChunks } from './frames.js';

const [begin, operation, insertFrame, end] = ['begin', 'operation', 'insert-frame', 'end'].map((name) => compileTemplate(import.meta.dirname, `${name}.hbs`));

export function* renderStatements({ filename, directory }, script) {
  const options = { data: { filename: path.basename(filename), directory } };
  yield begin({}, options);
  for (const instruction of script) {
    yield operation(instruction, options);
    for (const frame of instruction.frames ?? []) yield* frameStatements(frame, options);
  }
  yield end({}, options);
}

function* frameStatements(frame, options) {
  let chunks = [];
  for (const chunk of frameChunks(frame, options.data.directory)) {
    if (chunks.length > 0) yield insertFrame({ ...frame, chunks }, options);
    chunks = [chunk];
  }
  yield insertFrame({ ...frame, chunks, last: true }, options);
}
