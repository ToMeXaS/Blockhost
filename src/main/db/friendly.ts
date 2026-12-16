import { AppError } from '../errors'

const ER_CANNOT_USER = 1396
const ER_STATEMENT_TIMEOUT = 1969

export const existsError = (): AppError =>
  new AppError('DB_EXISTS', 'A database with that name already exists.')

/** Turns raw driver errors into friendly AppErrors; anything else passes through. */
export function friendly(err: unknown): unknown {
  if (err instanceof AppError) return err
  const e = err as { errno?: unknown; code?: unknown } | null
  if (e && typeof e === 'object' && (typeof e.errno === 'number' || typeof e.code === 'string')) {
    if (e.errno === ER_CANNOT_USER) return existsError()
    const code = typeof e.code === 'string' ? e.code : `error ${String(e.errno)}`
    return new AppError('DB_FAILED', `The database engine refused the request: ${code}`)
  }
  return err
}

/** Browser errors keep MariaDB's own message (the user wrote or triggered the statement). */
export function browserError(err: unknown): unknown {
  if (err instanceof AppError) return err
  const e = err as { errno?: unknown; sqlMessage?: unknown } | null
  if (e && e.errno === ER_STATEMENT_TIMEOUT) {
    return new AppError('DB_TIMEOUT', 'The query took longer than 30 seconds and was stopped.')
  }
  if (e && typeof e.sqlMessage === 'string' && e.sqlMessage) {
    return new AppError('DB_QUERY', e.sqlMessage)
  }
  return friendly(err)
}
