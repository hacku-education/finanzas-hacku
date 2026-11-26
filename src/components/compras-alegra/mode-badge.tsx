import { cn } from '@/lib/utils'
import type { DsAlegraMode } from '@/lib/purchase-docs/mode'

export function ModeBadge({ mode, className }: { mode: DsAlegraMode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold',
        mode === 'live' ? 'bg-red-100 text-red-700' : 'bg-sky-100 text-sky-800',
        className
      )}
    >
      {mode === 'live' ? 'Alegra real' : 'Simulación'}
    </span>
  )
}
