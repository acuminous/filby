const USES = ['pointerdown', 'keydown', 'click'];

let last = Date.now();

function used() {
  last = Date.now();
}

export function idleSeconds() {
  return Math.max(0, Math.floor((Date.now() - last) / 1000));
}

if (typeof document !== 'undefined') for (const use of USES) document.addEventListener(use, used, { capture: true, passive: true });
