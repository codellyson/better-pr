/**
 * Runs `task` now and again after each `delay()`, until it returns nothing or `stop` is called.
 * A hidden window only pauses repeats: the first run always happens, and coming back runs at once.
 */
export function poll(task: () => Promise<void>, delay: () => number | undefined): { now: () => Promise<void>, stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  async function now() {
    clearTimeout(timer)
    await task()
    clearTimeout(timer)
    const wait = delay()
    if (!stopped && wait !== undefined)
      timer = setTimeout(() => document.hidden || void now(), wait)
  }
  const onVisible = () => void (document.hidden || delay() === undefined || now())
  document.addEventListener('visibilitychange', onVisible)
  void now()
  return {
    now,
    stop() {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    },
  }
}
