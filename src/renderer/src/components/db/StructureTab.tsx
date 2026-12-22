import { useEffect, useState, type ReactNode } from 'react'
import type { DatabaseInfo, DbStructure } from '../../../../shared/types'
import { api, errorMessage } from '../../lib/api'
import { formatBytes, formatCount } from '../../lib/format'
import { KeyIcon } from '../icons'
import { Button, ErrorText, Table, Td, Th, trClass } from '../ui'

const yesNo = (b: boolean) => (b ? 'yes' : 'no')

function Section({
  title,
  empty,
  children
}: {
  title: string
  empty?: string
  children?: ReactNode
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-[13px] font-semibold text-text">{title}</h3>
      {empty ? <p className="text-sm text-faint">{empty}</p> : children}
    </section>
  )
}

/** One table's columns, indexes and foreign keys. */
export function StructureTab({ database, table }: { database: DatabaseInfo; table: string }) {
  const [structure, setStructure] = useState<DbStructure | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setStructure(null)
    setError(null)
    api
      .dbStructure(database.id, table)
      .then((s) => {
        if (alive) setStructure(s)
      })
      .catch((err) => {
        if (alive) setError(errorMessage(err))
      })
    return () => {
      alive = false
    }
  }, [database.id, table, attempt])

  if (error)
    return (
      <div className="space-y-2">
        <ErrorText>{error}</ErrorText>
        <Button size="sm" onClick={() => setAttempt((a) => a + 1)}>
          Try again
        </Button>
      </div>
    )
  if (!structure) return <p className="text-sm text-faint">Loading…</p>

  const summary = [
    structure.engine,
    structure.collation,
    `about ${formatCount(structure.rows)} ${structure.rows === 1 ? 'row' : 'rows'}`,
    formatBytes(structure.bytes)
  ].filter(Boolean)

  return (
    <div className="space-y-5">
      <p className="text-[13px] text-muted">{summary.join(', ')}</p>

      <Section title="Columns">
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Type</Th>
              <Th>Null</Th>
              <Th>Default</Th>
              <Th>Extra</Th>
              <Th>Comment</Th>
            </tr>
          </thead>
          <tbody>
            {structure.columns.map((c) => (
              <tr key={c.name} className={trClass}>
                <Td className="font-mono text-text">
                  <span className="inline-flex items-center gap-1.5">
                    {c.name}
                    {c.key && (
                      <>
                        <KeyIcon className="h-3.5 w-3.5 text-warn" />
                        <span className="sr-only">(key)</span>
                      </>
                    )}
                  </span>
                </Td>
                <Td className="font-mono">{c.type}</Td>
                <Td>{yesNo(c.nullable)}</Td>
                <Td className="font-mono">{c.default ?? '—'}</Td>
                <Td>{c.extra}</Td>
                <Td>{c.comment}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Section>

      <Section title="Indexes" empty={structure.indexes.length === 0 ? 'No indexes.' : undefined}>
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Columns</Th>
              <Th>Unique</Th>
            </tr>
          </thead>
          <tbody>
            {structure.indexes.map((i) => (
              <tr key={i.name} className={trClass}>
                <Td className="font-mono text-text">{i.name}</Td>
                <Td className="font-mono">{i.columns.join(', ')}</Td>
                <Td>{yesNo(i.unique)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Section>

      <Section
        title="Foreign keys"
        empty={structure.foreignKeys.length === 0 ? 'No foreign keys.' : undefined}
      >
        <Table>
          <thead>
            <tr>
              <Th>Name</Th>
              <Th>Columns</Th>
              <Th>On update</Th>
              <Th>On delete</Th>
            </tr>
          </thead>
          <tbody>
            {structure.foreignKeys.map((f) => (
              <tr key={f.name} className={trClass}>
                <Td className="font-mono text-text">{f.name}</Td>
                <Td className="font-mono">
                  {f.columns.join(', ')} → {f.refTable}({f.refColumns.join(', ')})
                </Td>
                <Td>{f.onUpdate}</Td>
                <Td>{f.onDelete}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Section>
    </div>
  )
}
