import type { Answered, Asked } from '../../src/workbook/grid/findingWork';
import { work } from '../../src/workbook/grid/findingWork';

type Heard = (event: { data: Answered }) => void;

export class SameThreadWorker {
  static made: SameThreadWorker[] = [];

  posted: Asked[] = [];
  terminated = false;
  #heard: Heard[] = [];
  #handle = work((answer) => this.says(structuredClone(answer)));

  constructor() {
    SameThreadWorker.made.push(this);
  }

  addEventListener(_: 'message', heard: Heard) {
    this.#heard.push(heard);
  }

  postMessage(asked: Asked) {
    const copy = structuredClone(asked);
    this.posted.push(copy);
    queueMicrotask(() => {
      if (!this.terminated) void this.#handle(copy);
    });
  }

  terminate() {
    this.terminated = true;
  }

  says(answer: Answered) {
    queueMicrotask(() => {
      if (!this.terminated) for (const heard of this.#heard) heard({ data: answer });
    });
  }
}
