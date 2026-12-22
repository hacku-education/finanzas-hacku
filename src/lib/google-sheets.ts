/**
 * Minimal Google Sheets client authenticated as a service account — no
 * `googleapis` dependency (spec 005: ~3 calls don't need an ~80 MB package).
 *
 * SERVER ONLY: signs a JWT with node:crypto and exchanges it for an access
 * token at oauth2.googleapis.com, then calls the Sheets v4 API with fetch.
 * Never logs or returns the private key or the token.
 */

import { createSign } from 'node:crypto'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets'
const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets'

export interface GoogleServiceAccountCredentials {
  clientEmail: string
  /** PEM private key, with real newlines (already unescaped from the env var). */
  privateKey: string
}

function base64url(input: string | Buffer): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Signs an RS256 service-account JWT and exchanges it for an OAuth2 access token. */
async function getAccessToken(creds: GoogleServiceAccountCredentials, signal?: AbortSignal): Promise<string> {
  const header = { alg: 'RS256', typ: 'JWT' }
  const nowSeconds = Math.floor(Date.now() / 1000)
  const claim = {
    iss: creds.clientEmail,
    scope: SHEETS_SCOPE,
    aud: TOKEN_URL,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  }
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claim))}`
  const signer = createSign('RSA-SHA256')
  signer.update(unsigned)
  signer.end()
  const signature = base64url(signer.sign(creds.privateKey))
  const jwt = `${unsigned}.${signature}`

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
    signal,
  })
  if (!res.ok) {
    // Never include the request body (carries the JWT) or any credential in the error.
    throw new Error(`No se pudo autenticar con Google (${res.status})`)
  }
  const data = (await res.json()) as { access_token?: string }
  if (!data.access_token) throw new Error('Google no devolvió un access token')
  return data.access_token
}

/** Reads all values of a range/tab (header row included). */
export async function getSheetValues(
  spreadsheetId: string,
  range: string,
  creds: GoogleServiceAccountCredentials,
  signal?: AbortSignal
): Promise<string[][]> {
  const token = await getAccessToken(creds, signal)
  const url = `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}`
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Error leyendo la hoja (${res.status}): ${body.slice(0, 300)}`)
  }
  const data = (await res.json()) as { values?: string[][] }
  return data.values ?? []
}

export interface SheetValuesWrite {
  range: string
  values: SheetCellValue[][]
}

/** A cell value: numbers are sent as numbers so the sheet can compute with them. */
export type SheetCellValue = string | number

/** Writes several cells/ranges in one call (valueInputOption=RAW — avoids injected formulas). */
export async function batchUpdateSheetValues(
  spreadsheetId: string,
  writes: SheetValuesWrite[],
  creds: GoogleServiceAccountCredentials,
  signal?: AbortSignal
): Promise<void> {
  if (writes.length === 0) return
  const token = await getAccessToken(creds, signal)
  const url = `${SHEETS_API}/${spreadsheetId}/values:batchUpdate`
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: writes.map((w) => ({ range: w.range, values: w.values })),
    }),
    signal,
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Error escribiendo en la hoja (${res.status}): ${body.slice(0, 300)}`)
  }
}

/**
 * Appends one row after the last row of the table that starts at `range`
 * (values.append + INSERT_ROWS). Google applies each append atomically, so
 * concurrent appends land on different rows. valueInputOption=RAW.
 */
export async function appendSheetRow(
  spreadsheetId: string,
  range: string,
  row: SheetCellValue[],
  creds: GoogleServiceAccountCredentials,
  signal?: AbortSignal
): Promise<void> {
  const token = await getAccessToken(creds, signal)
  const url = `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ values: [row] }),
    signal,
  })
  if (!res.ok) {
    const body = await res.text()
    throw new Error(`Error agregando la fila en la hoja (${res.status}): ${body.slice(0, 300)}`)
  }
}
