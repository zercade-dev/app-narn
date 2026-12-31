/**
 * Waits for `work`, but not longer than `ms`. It only ends the waiting: the work
 * goes on, and whatever it still does has to be all right after `error` was thrown.
 */
export async function withinTime<T>(work: Promise<T>, ms: number, error: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(error()), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}
