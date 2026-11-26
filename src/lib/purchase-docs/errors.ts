/**
 * Error de negocio: el documento requiere intervención humana.
 * Cualquier otro `Error` se trata como fallo técnico (estado `error`, reintentable).
 */
export class ReviewError extends Error {
  readonly estado: 'needs_review' | 'needs_provider'

  constructor(message: string, estado: 'needs_review' | 'needs_provider' = 'needs_review') {
    super(message)
    this.name = 'ReviewError'
    this.estado = estado
  }
}

export function isReviewError(e: unknown): e is ReviewError {
  return e instanceof ReviewError
}
