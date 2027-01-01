import { type Asked, work } from './findingWork';

const handle = work((answer) => postMessage(answer));

addEventListener('message', ({ data }: MessageEvent<Asked>) => void handle(data));
