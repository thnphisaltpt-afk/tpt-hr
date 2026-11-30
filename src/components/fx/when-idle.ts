/**
 * Runs `setup` once the browser is idle after the page has rendered (at most `timeout` ms later), so heavy one-off
 * work such as compiling WebGL shaders never delays the first paint or the first click. Returns a cleanup that
 * cancels the pending run or undoes what `setup` returned.
 */
export function whenIdle(setup: () => (() => void) | void, timeout = 1500): () => void {
  let cleanup: (() => void) | void;
  let done = false;
  const run = () => {
    if (!done) cleanup = setup();
  };
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
  const id = w.requestIdleCallback ? w.requestIdleCallback(run, { timeout }) : window.setTimeout(run, 300);
  return () => {
    done = true;
    if (w.cancelIdleCallback) w.cancelIdleCallback(id);
    else window.clearTimeout(id);
    cleanup?.();
  };
}
