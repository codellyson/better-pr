import { afterEach, expect, it, vi } from 'vitest'
import { poll } from './poll'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('checks once in a hidden window, pauses, and catches up when it is shown', async () => {
  vi.useFakeTimers()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  const task = vi.fn(async () => {})
  const { stop } = poll(task, () => 1000)
  await vi.advanceTimersByTimeAsync(5000)
  expect(task).toHaveBeenCalledTimes(1)

  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(1000)
  expect(task).toHaveBeenCalledTimes(3)

  stop()
  await vi.advanceTimersByTimeAsync(5000)
  expect(task).toHaveBeenCalledTimes(3)
})
