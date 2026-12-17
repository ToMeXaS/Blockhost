import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { DatabaseInfo, DbConnectionInfo, DbEngineStatus } from '../../../shared/types'
import { useCopy } from '../hooks/useCopy'
import { api, errorMessage } from '../lib/api'
import { ConfirmDialog } from './ConfirmDialog'
import { CopyButton, CopyRow } from './CopyRow'
import { ChevronDownIcon, ChevronRightIcon, GripIcon, MoreIcon } from './icons'
import { useToast } from './Toaster'
import { Button, ErrorText, Menu, type MenuEntry } from './ui'

const MASK = '••••••••'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <div className="text-[13px] font-medium text-text-2">{label}</div>
      <div className="min-w-0">{children}</div>
    </>
  )
}

function Snippet({ name, file, text }: { name: string; file: string; text: string }) {
  const { copied, copy } = useCopy()
  return (
    <div className="space-y-1.5">
      <div className="text-[13px] font-medium text-text-2">
        {name} <span className="font-mono font-normal text-faint">{file}</span>
      </div>
      <div className="relative rounded-btn border border-border-soft bg-sidebar">
        <pre className="overflow-x-auto px-3 py-2.5 pr-10 font-mono text-[13px] leading-relaxed text-text">
          {text}
        </pre>
        <div className="absolute top-1 right-1">
          <CopyButton copied={copied} onCopy={() => copy(text)} label={`Copy ${name} settings`} />
        </div>
      </div>
    </div>
  )
}

/** Reordering hooks for a card; omitted when the server has only one database. */
export interface CardReorder {
  /** Undefined at the top of the list. */
  onMoveUp?: () => void
  /** Undefined at the bottom of the list. */
  onMoveDown?: () => void
  /** The drag handle was pressed: the card may now be dragged. */
  onHandlePress: () => void
  /** The drag handle was released without dragging. */
  onHandleRelease: () => void
}

export function DatabaseCard({
  database,
  engine,
  onBrowse,
  onDeleted,
  reorder
}: {
  database: DatabaseInfo
  engine: DbEngineStatus | null
  onBrowse?: () => void
  onDeleted: () => void
  reorder?: CardReorder
}) {
  const toast = useToast()
  const [conn, setConn] = useState<DbConnectionInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [password, setPassword] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const [confirm, setConfirm] = useState<'reset' | 'delete' | null>(null)
  const { copied: justCopied, copy: copyText } = useCopy()
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  /** Bumped by Hide and Reset, so a reveal that resolves afterwards is ignored. */
  const revealToken = useRef(0)

  // The port is only known once the engine has started, so re-read it when the engine changes.
  useEffect(() => {
    let alive = true
    api
      .dbConnection(database.id)
      .then((c) => {
        if (!alive) return
        setConn(c)
        setError(null)
      })
      .catch((err) => {
        if (alive) setError(errorMessage(err))
      })
    return () => {
      alive = false
    }
  }, [database.id, engine?.state, engine?.port])

  function copy(key: string, text: string) {
    setCopiedKey(key)
    copyText(text)
  }

  const isCopied = (key: string) => justCopied && copiedKey === key

  const copyProps = (key: string, text: string) => ({
    copied: isCopied(key),
    onCopy: () => copy(key, text)
  })

  /** The password, or null when it failed or was overtaken by Hide or Reset. */
  async function revealPassword(): Promise<string | null> {
    const token = ++revealToken.current
    try {
      const p = await api.dbRevealPassword(database.id)
      return token === revealToken.current ? p : null
    } catch (err) {
      if (token === revealToken.current) toast.error(errorMessage(err))
      return null
    }
  }

  function hide() {
    revealToken.current++
    setPassword(null)
  }

  function toggleDetails() {
    if (open) hide()
    setOpen(!open)
  }

  async function show() {
    const p = await revealPassword()
    if (p !== null) setPassword(p)
  }

  async function copyPassword() {
    const p = password ?? (await revealPassword())
    if (p !== null) copy('password', p)
  }

  async function run(action: () => Promise<void>) {
    setConfirm(null)
    setBusy(true)
    try {
      await action()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const resetPassword = () =>
    run(async () => {
      hide()
      await api.dbResetPassword(database.id)
      hide()
      toast.success(`Password for ${database.name} reset. Update your plugin configs.`)
    })

  const remove = () =>
    run(async () => {
      await api.dbDelete(database.id)
      onDeleted()
    })

  const port = conn?.port ?? null
  const portText = port === null ? '<port>' : String(port)
  const passwordText = password ?? '<password>'

  const luckPerms = `storage-method: MySQL
data:
  address: 127.0.0.1:${portText}
  database: ${database.name}
  username: ${database.user}
  password: ${passwordText}`

  const coreProtect = `use-mysql: true
mysql-host: 127.0.0.1
mysql-port: ${portText}
mysql-database: ${database.name}
mysql-username: ${database.user}
mysql-password: ${passwordText}`

  const menuItems: MenuEntry[] = []
  if (reorder) {
    menuItems.push(
      { label: 'Move up', disabled: !reorder.onMoveUp, onSelect: () => reorder.onMoveUp?.() },
      { label: 'Move down', disabled: !reorder.onMoveDown, onSelect: () => reorder.onMoveDown?.() },
      'divider'
    )
  }
  menuItems.push(
    { label: 'Reset password', disabled: busy, onSelect: () => setConfirm('reset') },
    { label: 'Delete', danger: true, disabled: busy, onSelect: () => setConfirm('delete') }
  )

  return (
    <section className="rounded-card bg-panel">
      <div
        className={`group flex items-center gap-3 px-5 py-4 transition-colors ${
          onBrowse ? 'cursor-pointer hover:bg-panel-2/60' : ''
        } ${open ? 'rounded-t-card' : 'rounded-card'}`}
        onClick={onBrowse}
      >
        {reorder && (
          <span
            role="img"
            aria-label={`Reorder ${database.name}`}
            title="Drag to reorder"
            className="-ml-2 flex h-8 w-5 shrink-0 cursor-grab items-center justify-center text-faint transition-colors hover:text-text-2 active:cursor-grabbing"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={reorder.onHandlePress}
            onPointerUp={reorder.onHandleRelease}
          >
            <GripIcon className="h-4 w-4" />
          </span>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {onBrowse ? (
            <button
              type="button"
              aria-label={`Browse tables in ${database.name}`}
              className="min-w-0 truncate rounded-btn text-left font-mono text-[15px] font-semibold text-text transition-colors outline-none group-hover:text-accent focus-visible:ring-2 focus-visible:ring-accent"
              onClick={(e) => {
                e.stopPropagation()
                onBrowse()
              }}
            >
              {database.name}
            </button>
          ) : (
            <h2 className="min-w-0 truncate font-mono text-[15px] font-semibold text-text">
              {database.name}
            </h2>
          )}
          {onBrowse && (
            <ChevronRightIcon className="h-4 w-4 shrink-0 text-faint opacity-0 transition-opacity group-hover:opacity-100" />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" aria-expanded={open} aria-controls={detailsId} onClick={toggleDetails}>
            Connection details
            <ChevronDownIcon
              className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </Button>
          <Menu
            label="More actions"
            align="right"
            buttonClassName="inline-flex h-8 w-8 items-center justify-center rounded-btn border border-border-strong bg-panel-2 text-text-2 transition-colors hover:bg-nav-active"
            button={<MoreIcon className="h-4 w-4" />}
            items={menuItems}
          />
        </div>
      </div>
      {open && (
        <div id={detailsId} className="space-y-4 px-5 pb-5">
          {error && <ErrorText>{error}</ErrorText>}

          <div className="grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
            <Row label="Host">
              <CopyRow
                value="127.0.0.1"
                copyLabel="Copy host"
                {...copyProps('host', '127.0.0.1')}
              />
            </Row>
            <Row label="Port">
              {port === null ? (
                <CopyRow
                  value=""
                  display={<span className="font-sans text-faint">Starts when needed</span>}
                />
              ) : (
                <CopyRow
                  value={String(port)}
                  copyLabel="Copy port"
                  {...copyProps('port', String(port))}
                />
              )}
            </Row>
            <Row label="Database">
              <CopyRow
                value={database.name}
                copyLabel="Copy database name"
                {...copyProps('database', database.name)}
              />
            </Row>
            <Row label="User">
              <CopyRow
                value={database.user}
                copyLabel="Copy user"
                {...copyProps('user', database.user)}
              />
            </Row>
            <Row label="Password">
              <CopyRow
                value={password ?? MASK}
                display={password === null ? MASK : undefined}
                copyLabel="Copy password"
                copied={isCopied('password')}
                onCopy={() => void copyPassword()}
                extra={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    disabled={busy}
                    aria-pressed={password !== null}
                    aria-label={password === null ? 'Show password' : 'Hide password'}
                    onClick={() => (password === null ? void show() : hide())}
                  >
                    {password === null ? 'Show' : 'Hide'}
                  </Button>
                }
              />
            </Row>
            {conn?.jdbcUrl && (
              <Row label="JDBC URL">
                <CopyRow
                  value={conn.jdbcUrl}
                  copyLabel="Copy JDBC URL"
                  {...copyProps('jdbc', conn.jdbcUrl)}
                />
              </Row>
            )}
          </div>

          <details className="group rounded-btn border border-border-soft">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <div>
                <div className="text-sm font-medium text-text">Connect a plugin</div>
                <p className="mt-0.5 text-[13px] text-muted">
                  Settings for LuckPerms and CoreProtect.
                </p>
              </div>
              <ChevronDownIcon className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-4 border-t border-border-soft p-4 text-sm text-text-2">
              <p>
                Put these in the plugin&apos;s config file, then restart the server.
                {password === null && ' Click Show next to the password to fill it in.'}
              </p>
              <Snippet name="LuckPerms" file="plugins/LuckPerms/config.yml" text={luckPerms} />
              <Snippet
                name="CoreProtect"
                file="plugins/CoreProtect/config.yml"
                text={coreProtect}
              />
            </div>
          </details>
        </div>
      )}

      {confirm === 'reset' && (
        <ConfirmDialog
          title={`Reset the password for ${database.name}?`}
          body="Plugins using the old password will stop connecting until you update their config."
          confirmLabel="Reset password"
          onConfirm={() => void resetPassword()}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'delete' && (
        <ConfirmDialog
          title={`Delete ${database.name}?`}
          body="All its tables and data are removed. This can't be undone."
          confirmLabel="Delete database"
          danger
          onConfirm={() => void remove()}
          onCancel={() => setConfirm(null)}
        />
      )}
    </section>
  )
}
