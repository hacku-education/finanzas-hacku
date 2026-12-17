/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi } from 'vitest'
import { fetchAllRows } from './fetch-all'

function fakeTable(total: number, failAtFrom?: number) {
  const rows = Array.from({ length: total }, (_, i) => ({ id: i }))
  const calls: Array<{ order: string[]; from: number; to: number }> = []
  const build = () => {
    const order: string[] = []
    const builder: any = {
      order: vi.fn((col: string) => {
        order.push(col)
        return builder
      }),
      range: vi.fn((from: number, to: number) => {
        calls.push({ order: [...order], from, to })
        if (from === failAtFrom) return Promise.resolve({ data: null, error: { message: 'boom' } })
        return Promise.resolve({ data: rows.slice(from, to + 1), error: null })
      }),
    }
    return builder
  }
  return { build, calls }
}

describe('fetchAllRows', () => {
  it('reads past the 1000-row API cap, page by page, with an id tie-breaker', async () => {
    const t = fakeTable(2500)
    const { data, error } = await fetchAllRows(t.build)
    expect(error).toBeNull()
    expect(data).toHaveLength(2500)
    expect(t.calls.map((c) => [c.from, c.to])).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
    expect(t.calls.every((c) => c.order.includes('id'))).toBe(true)
  })

  it('stops after one request when the table has fewer rows than a page', async () => {
    const t = fakeTable(7)
    const { data } = await fetchAllRows(t.build)
    expect(data).toHaveLength(7)
    expect(t.calls).toHaveLength(1)
  })

  it('makes one extra empty request when the total is an exact multiple of the page size', async () => {
    const t = fakeTable(1000)
    const { data } = await fetchAllRows(t.build)
    expect(data).toHaveLength(1000)
    expect(t.calls).toHaveLength(2)
  })

  it('returns the error instead of a silently partial list', async () => {
    const t = fakeTable(2500, 1000)
    const { error } = await fetchAllRows(t.build)
    expect(error).toEqual({ message: 'boom' })
  })
})
