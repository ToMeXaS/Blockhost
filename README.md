<p align="center">
  <img src="build/icon.png" width="96" alt="" />
</p>

<h1 align="center">Blockhost</h1>

<p align="center">
  A Windows app that sets up and runs Minecraft Java Edition servers in a few clicks.<br />
  <a href="https://github.com/ToMeXaS/Blockhost/releases/latest"><strong>Download the latest release</strong></a>
</p>

![The Blockhost dashboard for a running Paper server: the servers on the left, a row of tabs, processor, memory and game speed for the last hour, the console, how to join, online players and worlds](docs/images/dashboard.png)

## Features

**Create a server in two steps.** Say whether you want plugins, mods or plain Minecraft, pick a
version, then choose how much memory it gets. Blockhost downloads the server (Paper, Purpur, Fabric,
NeoForge, Forge or Vanilla) and the right Java (Eclipse Temurin) for it, or uses your own Java.
Already have a server? Pick its folder and Blockhost detects the type and version.

![The New server page: types grouped by plugins, mods and plain Minecraft, with a name and a version](docs/images/new-server.png)

**See how it's doing at a glance.** The dashboard says whether the server is running smoothly, with
processor, memory and game speed over the last hour; click one for the full chart. Next to it are
the addresses to join with, who's online, the last backup and the worlds, and the live console sits
in the middle. The console highlights warnings and errors, filters chat and takes commands.

![The live console with timestamps, highlighted warnings and a command box](docs/images/console.png)

**Every server one click away.** Your servers are listed on the left, each with its own block and
color, how it's doing and how many players are on. Everything about the open one is in a single row
of tabs. Each server keeps the tab you were on, Ctrl+Tab cycles through them, and Blockhost opens on
the server you used last.

**Make it yours.** Settings, Server listing sets the server icon and a colored message with a live
preview of the multiplayer list. The icon also replaces the block in the app, and the app takes on
its color.

![Server listing settings with a live multiplayer-list preview, the icon and the message colors](docs/images/server-listing.png)

**Add mods and plugins.** Modrinth, Hangar and SpigotMC are searched together, with categories and
sorting, and a project listed on several sites shows up once. Each project has a page with its
gallery, versions and what else it needs. Whatever it needs is installed with it; turn plugins on and
off, update one or all, and removing one offers to remove what nothing else needs.

| Browse three sites at once                                                           | See a project before installing it                                                        |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| ![Plugin search results from Modrinth, Hangar and SpigotMC](docs/images/plugins.png) | ![A project page with gallery, what it needs and versions](docs/images/plugin-detail.png) |

**Move to a newer Minecraft version.** Settings, Name and version lists the newer versions and shows
which of your plugins or mods are ready for each. Blockhost backs the server up, swaps the
files only once everything has downloaded, and can update the plugins too. Restoring that backup
takes you back.

**Databases for plugins.** One click creates a MariaDB database for plugins like LuckPerms and
CoreProtect, with nothing to install and no account. Browse tables with sorting and search, edit, add
and delete rows (saved together after a preview), see each table's columns, and run SQL, all as the
database's own account, so nothing outside that database can be touched. Connection details are one
click to copy, ready to paste into a plugin, and databases are included in backups. If the database engine can't start,
backups of servers with databases fail until it's fixed.

![The Databases page with a database's connection details and the settings to paste into LuckPerms](docs/images/databases.png)

**One place for every setting.** Blockhost's own settings, the game rules in `server.properties` and
`bukkit.yml`, `spigot.yml`, Paper's configs and other YAML files are all under Settings, with one
search over everything and one button that saves it all. Each setting says what it does. YAML files
keep their comments and layout, and you can edit them as text.

| Game rules                                                                                 | Config files                                                                                 |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| ![The Gameplay settings from server.properties, in plain language](docs/images/config.png) | ![paper-global.yml as grouped settings with their explanations](docs/images/config-yaml.png) |

**Play with friends.** Invite sorts the ways in by who is joining: friends over the internet, friends
on your Wi-Fi, or you on this PC. For the internet, Blockhost opens the port on your router (UPnP), or
uses a free playit.gg tunnel when that isn't possible. There's a guide for doing it by hand too.

![The Invite page: opening the router or a playit.gg tunnel for friends over the internet, and the addresses for Wi-Fi and this PC](docs/images/invite.png)

**And the rest**

- Memory, Java and disk-limit settings
- Restarts a crashed server automatically (up to 3 times in 10 minutes)
- Closing the window keeps running servers going in the system tray, and Blockhost can start with
  Windows
- Start servers with Blockhost, restart them daily with in-game warnings, kick idle players, and use
  optimized JVM flags
- Asks before stopping a server while players are online
- Who's online, for how long and in which dimension, with a quick kick, on the dashboard
- Backups on demand or every 1 to 24 hours, keeping as many as you like; restore in place or as a new
  server
- Desktop notifications when a server crashes
- Scripts and other programs on your PC can start, stop and restart a server and send it commands,
  once you allow it for that server ([how](#controlling-servers-from-a-script))
- Updates itself from GitHub Releases

## Controlling servers from a script

Turn on _Settings, Starting and restarting, Let programs control it_ for the server. While Blockhost
is running, use `resources\cli\blockhost.cmd` in the folder it is installed in, normally
`%LOCALAPPDATA%\Programs\Blockhost`:

```bat
blockhost status
blockhost restart "My server"
blockhost send "My server" "say Hello"
```

It waits until the server is up or has stopped, and exits with 1 and the reason if something went
wrong. While players are online it only stops or restarts with `--force`, unless _Ask before
stopping_ is off. Servers without the setting can't be seen or controlled.

Any program running under your Windows account can use this. It goes over a named pipe, so no network
port is opened, and needs a token that changes every time Blockhost starts, kept in
`%APPDATA%\Blockhost\control.json`.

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
