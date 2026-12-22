'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DIAL_CODES, formatPhoneWithDialCode, splitPhone } from '@/lib/customer-billing-terms'

interface PhoneWithDialCodeInputProps {
  /** Stored value, e.g. "+57 3001234567" (legacy values may have no dial code). */
  value: string | null | undefined
  onChange: (value: string) => void
  /** Dial code used when the value has none (from the customer's sociedad). */
  defaultDialCode: string
  'aria-invalid'?: boolean
}

/**
 * Country dial code + number (spec 007): the collections phone is stored as
 * "+<code> <digits>" so the WhatsApp bot can use it as is.
 */
export function PhoneWithDialCodeInput({ value, onChange, defaultDialCode, ...rest }: PhoneWithDialCodeInputProps) {
  const parsed = splitPhone(value, defaultDialCode)
  // Kept locally so a picked code survives while the number is still empty.
  const [pickedDialCode, setPickedDialCode] = useState<string | null>(null)
  const dialCode = parsed.number ? parsed.dialCode : pickedDialCode ?? parsed.dialCode
  const number = parsed.number

  return (
    <div className="flex gap-2">
      <Select value={dialCode} onValueChange={(code) => {
        setPickedDialCode(code)
        onChange(formatPhoneWithDialCode(code, number))
      }}>
        <SelectTrigger className="w-[88px] shrink-0" aria-label="Indicativo del país">
          {/* Closed: only the code; the list shows code + country. */}
          <SelectValue>{dialCode}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {DIAL_CODES.map((d) => (
            <SelectItem key={d.code} value={d.code}>
              {d.code} {d.country}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Input
        inputMode="tel"
        placeholder="3001234567"
        value={number}
        onChange={(e) => onChange(formatPhoneWithDialCode(dialCode, e.target.value))}
        aria-invalid={rest['aria-invalid']}
      />
    </div>
  )
}
