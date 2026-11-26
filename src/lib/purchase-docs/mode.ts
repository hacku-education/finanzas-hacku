/**
 * Modo de escritura en Alegra para Documentos Soporte.
 *
 * Por defecto es `simulation`: se ejecuta todo el flujo (resolución, payload,
 * validaciones) pero NO se crea, actualiza ni adjunta nada en Alegra.
 * Para escribir de verdad hay que definir explícitamente `DS_ALEGRA_MODE=live`.
 */
export type DsAlegraMode = 'simulation' | 'live'

export function dsAlegraMode(env: Record<string, string | undefined> = process.env): DsAlegraMode {
  return env.DS_ALEGRA_MODE === 'live' ? 'live' : 'simulation'
}

export class AlegraWritesDisabledError extends Error {
  constructor(action: string) {
    super(`Modo simulación: no se ${action} en Alegra (definir DS_ALEGRA_MODE=live para habilitarlo)`)
    this.name = 'AlegraWritesDisabledError'
  }
}

/** Lanza si las escrituras de Documentos Soporte en Alegra no están habilitadas. */
export function assertDsAlegraWritesEnabled(action: string): void {
  if (dsAlegraMode() !== 'live') throw new AlegraWritesDisabledError(action)
}
