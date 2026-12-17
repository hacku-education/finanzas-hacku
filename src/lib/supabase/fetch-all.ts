/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * PostgREST (Supabase) returns at most 1000 rows per request (`max_rows`).
 * A plain `await query` on a bigger table silently returns only the first
 * 1000 rows, so lists and totals computed in the app come out short without
 * any error. `fetchAllRows` reads every page instead.
 *
 * `buildQuery` must return a NEW query builder on each call (filters and
 * orders included); pages are requested with `.range()`. An `id` order is
 * appended as a tie-breaker so pages never overlap or skip rows.
 *
 * Returns the same `{ data, error }` shape as a Supabase query.
 */
export const SUPABASE_PAGE_SIZE = 1000

export async function fetchAllRows<T = any>(
  buildQuery: () => any,
  pageSize: number = SUPABASE_PAGE_SIZE,
): Promise<{ data: T[]; error: any }> {
  const rows: T[] = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery()
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1)
    if (error) return { data: rows, error }
    const page = (data ?? []) as T[]
    rows.push(...page)
    if (page.length < pageSize) return { data: rows, error: null }
  }
}
