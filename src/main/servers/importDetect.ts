import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { ImportInspection, LaunchSpec, ServerType } from '../../shared/types'
import { resolveLaunchSpec } from '../providers/modloader'
import { neoForgeToMc } from '../providers/neoforge'
import { pathExists } from '../util/fs'
import { compareMcVersions, parseMcVersion } from '../util/mcVersion'
import { readZipText } from '../util/zip'
import { readPropertiesFile } from './properties'

const VERSION_RE = /^[\w.+-]+$/

/** The on-disk name of `name` in `files`, matched case-insensitively. */
function findFile(files: string[], name: string): string | undefined {
  return files.find((f) => f.toLowerCase() === name)
}

/** Directory entry names, or [] if the folder can't be read. */
async function list(path: string): Promise<string[]> {
  try {
    return await readdir(path)
  } catch {
    return []
  }
}

async function readText(path: string): Promise<string> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return ''
  }
}

function validVersion(v: string | null | undefined): string | null {
  return v && VERSION_RE.test(v) && parseMcVersion(v) !== null ? v : null
}

function sanitizeName(dir: string): string {
  const name = basename(dir)
    .replace(/[^\w .()-]/g, '')
    .trim()
    .slice(0, 48)
    .replace(/[. ]+$/, '')
  return name || 'Imported server'
}

async function readPort(dir: string): Promise<number> {
  try {
    const entry = (await readPropertiesFile(dir)).find((e) => e.key === 'server-port')
    const port = Number(entry?.value)
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : 25565
  } catch {
    return 25565
  }
}

async function jarVersion(jar: string): Promise<string | null> {
  const text = await readZipText(jar, 'version.json')
  if (text === null) return null
  try {
    const parsed = JSON.parse(text) as { id?: unknown; name?: unknown }
    const id = typeof parsed.id === 'string' ? parsed.id : parsed.name
    return validVersion(typeof id === 'string' ? id : null)
  } catch {
    return null
  }
}

async function launchOf(dir: string): Promise<LaunchSpec | null> {
  try {
    return await resolveLaunchSpec(dir)
  } catch {
    return null
  }
}

interface Detected {
  type: ServerType | null
  mcVersion: string | null
  launch: LaunchSpec | null
  vanillaGuess?: boolean
  loader?: string
}

async function detectNeoForge(dir: string, runBat: string): Promise<Detected | null> {
  const folders = await list(join(dir, 'libraries', 'net', 'neoforged', 'neoforge'))
  if (!/net\/neoforged/i.test(runBat) && folders.length === 0) return null
  const mc = folders
    .map((v) => validVersion(neoForgeToMc(v)))
    .filter((v): v is string => v !== null)
    .sort(compareMcVersions)
    .at(-1)
  return {
    type: 'neoforge',
    mcVersion: mc ?? null,
    launch: await launchOf(dir),
    loader: 'NeoForge'
  }
}

async function detectForge(dir: string, runBat: string, files: string[]): Promise<Detected | null> {
  const folders = await list(join(dir, 'libraries', 'net', 'minecraftforge', 'forge'))
  const jar = files.find((f) => /^forge-.+\.jar$/i.test(f) && !/installer|shim/i.test(f))
  if (!/net\/minecraftforge/i.test(runBat) && folders.length === 0 && !jar) return null
  let mc: string | null = null
  const folder = folders
    .filter((f) => f.includes('-') && validVersion(f.split('-')[0]))
    .sort((a, b) => compareMcVersions(a.split('-')[0], b.split('-')[0]))
    .at(-1)
  if (folder) mc = folder.split('-')[0]
  else if (jar) mc = /^forge-(\d[\w.]*?)-/i.exec(jar)?.[1] ?? null
  return {
    type: 'forge',
    mcVersion: validVersion(mc),
    launch: await launchOf(dir),
    loader: 'Forge'
  }
}

async function fabricVersion(dir: string, serverJar: string): Promise<string | null> {
  const root = join(dir, '.fabric', 'server')
  const names: string[] = []
  for (const name of await list(root)) {
    names.push(name)
    for (const child of await list(join(root, name))) names.push(child)
  }
  for (const name of names) {
    const v = validVersion(/minecraft-?(\d[\w.-]*?)(?:-server)?\.jar$/i.exec(name)?.[1])
    if (v) return v
  }
  return jarVersion(join(dir, serverJar))
}

function pickJar(files: string[]): string | null {
  const server = findFile(files, 'server.jar')
  if (server) return server
  const jars = files.filter((f) => /\.jar$/i.test(f) && !/installer/i.test(f))
  return jars.length === 1 ? jars[0] : null
}

async function highestVersionDir(dir: string): Promise<string | null> {
  const found = (await list(join(dir, 'versions'))).filter((v) => VERSION_RE.test(v))
  found.sort(compareMcVersions)
  return found.at(-1) ?? null
}

async function detectJarServer(dir: string, files: string[]): Promise<Detected> {
  const jar = pickJar(files)
  if (!jar) return { type: null, mcVersion: null, launch: null }

  let type: ServerType | null = null
  if (findFile(files, 'purpur.yml')) type = 'purpur'
  else if (
    findFile(files, 'paper.yml') ||
    (await pathExists(join(dir, 'config', 'paper-global.yml')))
  )
    type = 'paper'
  else if (/^purpur/i.test(jar)) type = 'purpur'
  else if (/^paper/i.test(jar)) type = 'paper'

  let mcVersion = validVersion(await highestVersionDir(dir))
  if (!mcVersion) {
    const cached = (await list(join(dir, 'cache')))
      .map((f) => validVersion(/^mojang_(.+)\.jar$/i.exec(f)?.[1]))
      .find((v) => v !== null)
    mcVersion = cached ?? null
  }
  const hasVersionJson = (await readZipText(join(dir, jar), 'version.json')) !== null
  mcVersion = mcVersion ?? (await jarVersion(join(dir, jar)))

  return {
    type: type ?? 'vanilla',
    mcVersion,
    launch: { args: ['-jar', jar] },
    vanillaGuess: type === null && !hasVersionJson
  }
}

async function detect(dir: string): Promise<Detected> {
  const files = await list(dir)
  const runBatName = findFile(files, 'run.bat')
  const runBat = runBatName ? await readText(join(dir, runBatName)) : ''
  const neo = await detectNeoForge(dir, runBat)
  if (neo) return neo
  const forge = await detectForge(dir, runBat, files)
  if (forge) return forge
  const fabricJar = findFile(files, 'fabric-server-launch.jar')
  if (fabricJar) {
    return {
      type: 'fabric',
      mcVersion: await fabricVersion(dir, findFile(files, 'server.jar') ?? 'server.jar'),
      launch: { args: ['-jar', fabricJar] }
    }
  }
  return detectJarServer(dir, files)
}

/** Works out what kind of server lives in `dir`. Never throws for unreadable optional files. */
export async function inspectServerDir(dir: string): Promise<ImportInspection> {
  const found = await detect(dir)
  const warnings: string[] = []
  if (!found.launch)
    warnings.push(
      found.loader
        ? `Found a ${found.loader} install but no run.bat or server jar to start it.`
        : 'No server jar was found in this folder.'
    )
  else {
    if (found.mcVersion === null)
      warnings.push("Couldn't tell the Minecraft version. Pick it below.")
    if (found.vanillaGuess) warnings.push("Couldn't tell the server type for sure. Check it below.")
  }
  const eula = await readText(join(dir, 'eula.txt'))
  return {
    dir,
    name: sanitizeName(dir),
    type: found.launch ? found.type : null,
    mcVersion: found.mcVersion,
    port: await readPort(dir),
    eulaAccepted: /^\s*eula\s*=\s*true\s*$/im.test(eula),
    launch: found.launch,
    warnings
  }
}
