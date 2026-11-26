/**
 * Ejecuta `worker` sobre cada elemento con un máximo de `concurrency` tareas a la vez.
 * Un fallo no detiene la cola: se reporta en `onError` y se sigue con el resto.
 */
export async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
  onError?: (item: T, error: unknown) => void
): Promise<void> {
  let next = 0
  const runners = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (next < items.length) {
      const item = items[next++]
      try {
        await worker(item)
      } catch (e) {
        onError?.(item, e)
      }
    }
  })
  await Promise.all(runners)
}
