import { ReviewError } from './errors'
import { cardLast4 } from './validate'
import type { BankAccountLike, CardType, PaymentCard, ResolvedPayment } from './types'

/**
 * Cuenta de Alegra y método de pago para un recibo con tarjeta (igual que el Worker):
 *
 * - Sin 4 dígitos → needs_review.
 * - Tarjeta registrada (activa) → su cuenta. Es débito si el recibo dice débito; si el recibo no
 *   dice crédito, se usa el `tipo` de la tarjeta y, si no está, el tipo de la cuenta en Alegra
 *   (cualquier cuenta que no sea `credit-card` → débito).
 * - No registrada → cuentas `credit-card` activas de Alegra cuyo nombre/número/descripción contenga
 *   los 4 dígitos: una → esa; varias → needs_review.
 * - Ninguna → cuenta de transferencia (`DS_TRANSFER_ACCOUNT_ID`) con método `transfer`.
 */
export function resolvePayment(params: {
  cardLast4: string | null | undefined
  cardType: CardType | null | undefined
  cards: PaymentCard[]
  accounts: BankAccountLike[]
  transferAccountId: string | null | undefined
}): ResolvedPayment {
  const last4 = cardLast4(params.cardLast4)
  if (!last4) {
    throw new ReviewError('el recibo muestra tarjeta pero no los últimos 4 dígitos: no sé si es una tarjeta propia')
  }
  const cardType = params.cardType ?? 'unknown'

  const card = params.cards.find((c) => c.ultimos4 === last4 && c.activo !== false)
  if (card) {
    const accountId = String(card.alegra_cuenta_id)
    let debit: boolean
    if (cardType === 'debit') debit = true
    else if (cardType === 'credit') debit = false
    else if (card.tipo) debit = card.tipo === 'debit'
    else {
      const account = params.accounts.find((a) => String(a.id) === accountId)
      debit = !!account && account.type !== 'credit-card'
    }
    return { accountId, method: debit ? 'debit-card' : 'credit-card' }
  }

  const method = cardType === 'debit' ? 'debit-card' : 'credit-card'
  const hits = params.accounts.filter(
    (a) =>
      a.type === 'credit-card' &&
      a.status !== 'inactive' &&
      `${a.name ?? ''} ${a.number ?? ''} ${a.description ?? ''}`.includes(last4)
  )
  if (hits.length === 1) return { accountId: String(hits[0].id), method }
  if (hits.length > 1) {
    throw new ReviewError(
      `la tarjeta ****${last4} coincide con varias cuentas de Alegra: ${hits.map((a) => a.name).join(', ')}; registrarla en Tarjetas`
    )
  }

  if (!params.transferAccountId) {
    throw new ReviewError(`tarjeta ****${last4} no registrada y no hay DS_TRANSFER_ACCOUNT_ID para la transferencia`)
  }
  return { accountId: String(params.transferAccountId), method: 'transfer' }
}
