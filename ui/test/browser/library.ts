import type { Page } from '@playwright/test';
import Yadda from 'yadda';

export type World = { page: Page };

type Define = (signature: string | RegExp, step: (world: World, ...args: string[]) => Promise<unknown>) => Library;

export type Library = Yadda.BaseLibrary & { given: Define; when: Define; then: Define };

export function library() {
  return Yadda.localisation.English.localise(new Yadda.ContextParamLibrary()) as Library;
}
