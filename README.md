<p align="center">
  <img src="build/icon.png" width="96" alt="" />
</p>

<h1 align="center">Blockhost</h1>

<p align="center">
  A Windows app that sets up and runs Minecraft Java Edition servers in a few clicks.<br />
  <a href="https://github.com/ToMeXaS/Blockhost/releases/latest"><strong>Download the latest release</strong></a>
</p>

![The Blockhost dashboard for a running Paper server: the sidebar with every server and page, players, CPU, RAM and TPS with their last hour, the console, online players and worlds](docs/images/dashboard.png)

## Features

**Create a server in three steps.** Pick Vanilla, Paper, Purpur, Fabric, Forge or NeoForge and a
Minecraft version. Blockhost downloads the server and the right Java (Eclipse Temurin) for it, or
uses your own Java. Already have one? Point New server at a folder you already have and Blockhost
detects the type and version.

![The new server wizard with the six server types and a version picker](docs/images/new-server.png)

**Watch it run.** The dashboard opens with players, CPU, RAM and TPS, each with bars for its last
hour; click CPU, RAM or TPS for the full chart. Below are the live console with a count of warnings
and errors, who's online, the last backup, the worlds and the server's details. The header shows how
long the server has been up and when its next daily restart is. The console highlights warnings and
errors, filters chat and takes commands.

**Make it yours.** Settings → Server listing sets the server icon and a colored MOTD with a live
preview of the multiplayer list. The icon also shows in the sidebar when the window is narrow.

![Settings → Server listing with a live multiplayer-list preview, the icon picker and the MOTD editor](docs/images/server-listing.png)

**Every server in the sidebar.** Your servers are listed down the left with a
square that shows whether each is running, and the selected server's pages are right below. Each
server keeps the page you were on, Ctrl+Tab cycles through them, and Blockhost opens on the server you used last.

![The live console with timestamps, highlighted warnings and a command box](docs/images/console.png)

**Add mods and plugins.** Modrinth, Hangar and SpigotMC are searched together, with categories and
sorting, and a project listed on several sources shows up once. Each project has a page with its
gallery, versions and a dependency preview. Dependencies are installed automatically; enable,
disable, update one or all, and removal cleans up orphaned dependencies.

| Browse three sources at once                                                         | See a project before installing it                                                       |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| ![Plugin search results from Modrinth, Hangar and SpigotMC](docs/images/plugins.png) | ![A project page with gallery, dependencies and versions](docs/images/plugin-detail.png) |

**Move to a newer Minecraft version.** Settings → Minecraft version lists the newer versions and
shows which of your plugins or mods are ready for each. Blockhost backs the server up, swaps the
files only once everything has downloaded, and can update the plugins too. Restoring that backup
takes you back.

**Databases for plugins.** One click creates a MariaDB database for plugins like LuckPerms and
CoreProtect — no install, no account. Browse tables with sorting and search, edit, add and delete
rows (saved together after a preview), see each table's structure, and run SQL in a console — all
as the database's own account, so nothing outside that database can be touched. Connection details
are one click to copy, and databases are included in backups. If the database engine can't start,
backups of servers with databases fail until it's fixed.

![The Databases page with a database's connection details, JDBC URL and plugin setup help](docs/images/databases.png)

**Edit the config without hunting through files.** A searchable, categorised `server.properties`
editor explains each setting. `bukkit.yml`, `spigot.yml`, Paper's configs and other YAML files get
grouped, searchable forms that keep their comments and layout, or you can edit the raw text.

| `server.properties`                                                                             | YAML configs                                                                                        |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| ![The server.properties editor with categories and plain-language help](docs/images/config.png) | ![The paper-global.yml editor with grouped keys and a Form/Raw toggle](docs/images/config-yaml.png) |

**And the rest**

- RAM, JVM and disk-limit settings
- Restarts a crashed server automatically (up to 3 times in 10 minutes)
- Closing the window keeps running servers going in the system tray, and Blockhost can start with
  Windows
- Start servers with Blockhost, restart them daily with in-game warnings, kick idle players, and use
  optimized JVM flags
- Asks before stopping a server while players are online
- Who's online, for how long and in which dimension, with a quick kick, on the dashboard
- Backups on demand or every 1–24 hours, with retention; restore in place or as a new server
- Opens the port on your router automatically (UPnP), or shares the server through a free
  playit.gg tunnel when that isn't possible, plus LAN addresses and a port-forwarding guide
- Desktop notifications when a server crashes
- Updates itself from GitHub Releases

![The Connect page with router port opening (UPnP), a playit.gg tunnel and the addresses to join from](docs/images/connect.png)

## Develop

```bash
npm install
npm run dev               # start the app with hot reload
npm test                  # unit tests
npm run test:integration  # real downloads from Paper, Modrinth, Hangar, Spiget, playit and MariaDB (slow, needs internet)
npm run build:win         # build dist/Blockhost-<version>-setup.exe
```

## Where things live

- App data: `%APPDATA%\Blockhost\` (`servers.json`, `settings.json`, `java\temurin-<major>\`,
  `playit\`, `cache\`, `mariadb\` (the database engine and its data), `databases.json`)
- Backups: `%APPDATA%\Blockhost\backups\` by default, changeable in the app
- Servers: `Documents\MinecraftServers\<name>` by default, chosen per server

Updating or reinstalling the app leaves servers, settings and backups alone.

## Releasing an update

1. `npm version patch` (or `minor`)
2. `git push --follow-tags`

Pushing a `v*` tag runs the [Release workflow](.github/workflows/release.yml): it checks the tag
matches `package.json`, runs the tests, builds `Blockhost-<version>-setup.exe` and uploads it with
its `.blockmap` and `latest.yml` to a draft GitHub release on `ToMeXaS/Blockhost`, then publishes the
release and announces it on Discord. The release stays a draft only while the installer uploads, so
installed apps never see a half-uploaded release.

The draft's notes are written from the commit messages since the previous tag, so write them as
[conventional commits](https://www.conventionalcommits.org/): `feat:` goes under _New_, `fix:` under
_Fixes_, other types under _Other changes_, and `ci`, `docs`, `test`, `chore`, `build` and `style`
are left out. Installed apps check on launch, every 15 minutes and on wake (unless automatic updates
are turned off in settings), download the update in the background, and install it once the user
chooses to.

To publish from your machine instead, set `GH_TOKEN` (PowerShell: `$env:GH_TOKEN = gh auth token`)
and run `npm run release`.

Updates only work in installed builds (`npm run dev` never checks). Unsigned builds may show a
SmartScreen warning on first install only.

## Architecture

All side effects run in the Electron main process (`src/main`): providers per server type, Java
management, the process manager, and the server, player, config, content, backup and tunnel
services. Mod and plugin sources (Modrinth, Hangar, Spiget) are adapters behind one content
provider interface (`src/main/content/providers`). The
sandboxed renderer (`src/renderer`) reaches them only through the allow-listed `window.blockhost`
bridge (`src/preload`, `src/shared/api.ts`), and every call is validated with zod.
