/**
 * v1.47: after signing in, the launch intro plays first; the first-run tour and the "งานวันนี้" popup wait for it.
 * The sign-in form sets the flag just before opening the system; the intro clears it and fires the event when it ends
 * (or at once when it decides not to play), so anything waiting continues.
 */
export const LAUNCH_FLAG = "em-launch";
export const LAUNCH_DONE = "em-launch-done";

const flagged = () => {
  try {
    return sessionStorage.getItem(LAUNCH_FLAG) === "1";
  } catch {
    return false;
  }
};

export function markLaunch() {
  try {
    sessionStorage.setItem(LAUNCH_FLAG, "1");
  } catch {}
}

export function endLaunch() {
  try {
    sessionStorage.removeItem(LAUNCH_FLAG);
  } catch {}
  window.dispatchEvent(new Event(LAUNCH_DONE));
}

/** Runs `cb` once the launch intro is over (right away when there is none). Returns a cleanup. */
export function afterLaunch(cb: () => void): () => void {
  if (!flagged()) {
    cb();
    return () => {};
  }
  const on = () => cb();
  window.addEventListener(LAUNCH_DONE, on, { once: true });
  return () => window.removeEventListener(LAUNCH_DONE, on);
}

export const pendingLaunch = flagged;
