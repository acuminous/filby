import Yadda from 'yadda';

import dictionary, { isTerm } from './dictionary.js';
import type { Context } from './world.js';

type Signature = string | string[];
type Step = (context: Context, ...values: never[]) => Promise<unknown>;
type Define = (signature: Signature, step: Step) => Library;

export type Library = Yadda.ContextParamLibrary & { given: Define; when: Define; then: Define };

export function library() {
  const vocabulary = new Yadda.ContextParamLibrary(dictionary);
  const define = vocabulary.define.bind(vocabulary);
  vocabulary.define = (signatures, ...rest) => {
    for (const signature of [signatures].flat()) {
      for (const [, term] of String(signature).matchAll(/\$(\w+)/g)) {
        if (!isTerm(term as string)) throw new Error(`The step '${signature}' uses the term $${term}, which the dictionary does not define`);
      }
    }
    return define(signatures, ...rest);
  };
  return Yadda.localisation.English.localise(vocabulary) as Library;
}
