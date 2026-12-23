import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { DatabaseInfo, DbConnectionInfo, DbEngineStatus } from '../../../shared/types'
import { useCopy } from '../hooks/useCopy'
import { api, errorMessage } from '../lib/api'
import { dayTime } from '../lib/format'
import { ConfirmDialog } from './ConfirmDialog'
import { CopyButton, CopyRow } from './CopyRow'
import { ChevronDownIcon, GripIcon, MoreIcon } from './icons'
import { useToast } from './Toaster'
import {
  Button,
  ErrorText,
  listRowClass,
  Menu,
  rowMenuClass,
  Segmented,
  type MenuEntry
} from './ui'

const MASK = '••••••••'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <div className="text-[13px] font-medium text-text-2">{label}</div>
      <div className="min-w-0">{children}</div>
    </>
  )
}

type PluginId = 'luckperms' | 'coreprotect'

const PLUGINS: { value: PluginId; label: string; file: string }[] = [
  { value: 'luckperms', label: 'LuckPerms', file: 'plugins/LuckPerms/config.yml' },
  { value: 'coreprotect', label: 'CoreProtect', file: 'plugins/CoreProtect/config.yml' }
]

/** Reordering hooks for a card; omitted when the server has only one database. */
export interface CardReorder {
  /** Undefined at the top of the list. */
  onMoveUp?: () => void
  /** Undefined at the bottom of the list. */
  onMoveDown?: () => void
  /** The drag handle was pressed: the card may be dragged until the pointer is released. */
  onHandlePress: () => void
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
  onBrowse: () => void
  onDeleted: () => void
  reorder?: CardReorder
}) {
  const toast = useToast()
  const [conn, setConn] = useState<DbConnectionInfo | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [password, setPassword] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [plugin, setPlugin] = useState<PluginId>('luckperms')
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
      toast.success(`${database.name} has a new password. Put it in your plugins’ config files.`)
    })

  const remove = () =>
    run(async () => {
      await api.dbDelete(database.id)
      onDeleted()
    })

  const port = conn?.port ?? null
  const portText = port === null ? '<port>' : String(port)
  const passwordText = password ?? '<password>'

  const snippets: Record<PluginId, string> = {
    luckperms: `storage-method: MySQL
data:
  address: 127.0.0.1:${portText}
  database: ${database.name}
  username: ${database.user}
  password: ${passwordText}`,
    coreprotect: `use-mysql: true
mysql-host: 127.0.0.1
mysql-port: ${portText}
mysql-database: ${database.name}
mysql-username: ${database.user}
mysql-password: ${passwordText}`
  }
  const pluginFile = PLUGINS.find((p) => p.value === plugin)!.file

  const madeOn = dayTime(database.createdAt, Date.now()).replace(/^(Today|Yesterday)/, (d) =>
    d.toLowerCase()
  )

  const menuItems: MenuEntry[] = []
  if (reorder) {
    menuItems.push(
      { label: 'Move up', disabled: !reorder.onMoveUp, onSelect: () => reorder.onMoveUp?.() },
      { label: 'Move down', disabled: !reorder.onMoveDown, onSelect: () => reorder.onMoveDown?.() },
      'divider'
    )
  }
  menuItems.push(
    { label: 'New password', disabled: busy, onSelect: () => setConfirm('reset') },
    { label: 'Delete', danger: true, disabled: busy, onSelect: () => setConfirm('delete') }
  )

  return (
    <section>
      <div className={listRowClass}>
        {reorder && (
          <span
            role="img"
            aria-label={`Reorder ${database.name}`}
            title="Drag to reorder"
            className="-ml-1.5 flex h-7 w-5 shrink-0 cursor-grab items-center justify-center text-muted transition-colors hover:text-text active:cursor-grabbing"
            onPointerDown={reorder.onHandlePress}
          >
            <GripIcon className="h-4 w-4" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 title={database.name} className="truncate font-mono text-sm font-medium">
            {database.name}
          </h3>
          <p className="text-[13px] text-muted">Made {madeOn}</p>
        </div>
        <Button size="sm" aria-expanded={open} aria-controls={detailsId} onClick={toggleDetails}>
          Connection details
          <ChevronDownIcon
            className={`h-4 w-4 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </Button>
        <Button
          size="sm"
          variant="primary"
          aria-label={`Open the tables of ${database.name}`}
          disabled={busy}
          onClick={onBrowse}
        >
          Open tables
        </Button>
        <Menu
          label={`More for ${database.name}`}
          align="right"
          buttonClassName={rowMenuClass}
          button={<MoreIcon className="h-4 w-4" />}
          items={menuItems}
        />
      </div>
      {open && (
        <div id={detailsId} className="space-y-5 border-t border-border px-4 pt-3.5 pb-4">
          {error && <ErrorText>{error}</ErrorText>}

          <div className="grid max-w-[620px] grid-cols-[96px_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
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
                  display={
                    <span className="font-sans text-muted">Shown once the database runs</span>
                  }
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

          <div className="max-w-[620px] space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <h4 className="font-medium">Ready to paste into a plugin</h4>
              <Segmented label="Plugin" value={plugin} onChange={setPlugin} options={PLUGINS} />
            </div>
            <div className="relative rounded-btn bg-inset">
              <pre className="overflow-x-auto px-3 py-2.5 pr-10 font-mono text-[13px] leading-relaxed">
                {snippets[plugin]}
              </pre>
              <div className="absolute top-1 right-1">
                <CopyButton {...copyProps('snippet', snippets[plugin])} label="Copy the settings" />
              </div>
            </div>
            <p className="text-[13px] text-muted">
              Goes in <span className="font-mono text-text-2">{pluginFile}</span>. Restart the
              server afterwards.
              {password === null && ' Click Show next to the password to fill it in here.'}
            </p>
          </div>
        </div>
      )}

      {confirm === 'reset' && (
        <ConfirmDialog
          title={`Give ${database.name} a new password?`}
          body="Plugins that use the old one stop connecting until you put the new one in their config files."
          confirmLabel="Make a new password"
          onConfirm={() => void resetPassword()}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm === 'delete' && (
        <ConfirmDialog
          title={`Delete ${database.name}?`}
          body="Everything plugins saved in it is lost. You can’t undo this."
          confirmLabel="Delete database"
          danger
          onConfirm={() => void remove()}
          onCancel={() => setConfirm(null)}
        />
      )}
    </section>
  )
}
