export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish);
  });
}

export async function waitUntil(
  epochMs: number,
  signal: AbortSignal,
): Promise<boolean> {
  while (Date.now() < epochMs) {
    if (signal.aborted) {
      return false;
    }
    await sleep(epochMs - Date.now(), signal);
  }
  return true;
}
