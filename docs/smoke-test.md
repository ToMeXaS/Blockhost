# Manual smoke test (packaged build)

Run on a clean Windows 10/11 machine (no Java installed) using `dist/Blockhost-<version>-setup.exe`.

- [ ] Installer runs per-user, creates a desktop shortcut, and the app opens
- [ ] For each type (Vanilla, Paper, Purpur, Fabric, Forge, NeoForge), on its newest stable version:
  - [ ] the wizard creates the server and the install completes
  - [ ] Start reaches Running; `list` returns a reply in the console
  - [ ] the client joins via `localhost:<port>`
  - [ ] Stop reaches Stopped with exit code 0
- [ ] One legacy version (Paper 1.16.5) installs Java 8 and starts
- [ ] Changing Player limit (Settings, Players and access) is applied after a restart
- [ ] Dashboard, server running: joining shows the player under Players with their world and session time; Kick (after Confirm) removes them
- [ ] Dashboard: a player opped from the Console shows as "Op" under Players
- [ ] Players on a Forge or NeoForge server fills after a player joins
- [ ] A second server on the same port shows "Port … is already in use" when started while the first runs
- [ ] Closing the window with a running server hides Blockhost to the tray (with a notification the first time) and the server keeps running; clicking the tray icon, or starting Blockhost again, brings the window back
- [ ] The tray icon's menu lists running servers with Open and Stop; Stop asks first while players are online; Quit shows the stop-and-quit dialog, and no java.exe remains afterwards
- [ ] Closing the window with nothing running quits; with "Keep servers running when closed" off, closing shows the stop-and-quit dialog
- [ ] "Start with Windows" on: after signing in, Blockhost is in the tray without a window and servers set to start with it are running; uninstalling removes the startup entry
- [ ] Settings, Name and version: a Paper, Fabric, Forge and NeoForge server on an older version each change to a newer one and start; Backups lists one "Made before changing the version"
- [ ] Restoring the backup "Made before changing the version" brings back the old version, and the server starts
- [ ] Changing version offline, or with a file in the server folder held open, shows an error and leaves the server on its old version
- [ ] Disconnecting from the network still shows cached version lists with the offline banner
- [ ] Invite: "Open it for me" under Open your router, with the server running, shows an address to copy; the dashboard shows the same address under Over the internet
- [ ] Stopping the server closes the router port (check the router's page if possible)
- [ ] On a CGNAT or no-router network, a warning says so and points to playit.gg
- [ ] Invite: "Link playit.gg account" opens playit.gg in the browser; accepting there shows the sharing switch in Blockhost
- [ ] Sharing a running Paper server downloads the agent once, shows "Connecting…" then an address; a client on a different network (e.g. phone hotspot) joins with that address
- [ ] Stopping the server greys the address; starting it again shows the same address
- [ ] A server that is not shared is not reachable from outside, even when it uses the same port as a stopped shared server
- [ ] Unlink removes the switch; no playitd.exe remains in Task Manager after the app quits
- [ ] Paper server: the Plugins tab finds and installs a plugin (e.g. LuckPerms); after a restart the console shows it loading
- [ ] Fabric server: installing Chunky (a server-side mod that requires Fabric API) also installs Fabric API; the note names both; after a restart the server starts with both
- [ ] A jar copied into mods/ by hand says "from Modrinth" once identified, or "added by hand"
- [ ] Remove is disabled while the server runs; after stopping, removing Fabric API warns that Chunky needs it
- [ ] Switching servers while on Settings shows the new server's values, and an open delete confirmation or Java-install prompt does not carry over
- [ ] Console filters (Everything / Warnings / Chat) work, ↑/↓ recall earlier commands, and "Jump to latest" appears after scrolling up
- [ ] With the network disconnected, the Rubik and IBM Plex Mono fonts still render (no fallback fonts)
- [ ] Below 1000px a ready update still shows in the narrow server list
- [ ] Force kill appears in the "⋯" menu only after the server has been stopping for 30 seconds
- [ ] Performance: on a running Paper server, the dashboard shows Processor, Memory (used of its limit) and Game speed (of 20 TPS) with live values; values change every ~5 seconds
- [ ] Performance: the Console shows no `tps` commands or `TPS from last…` replies while stats are polled, and typing `tps` yourself (try several times) still shows the reply
- [ ] Performance: a vanilla 1.21 server shows TPS from `tick query` with a clean console; a vanilla 1.20.1 server shows no game speed
- [ ] Performance: a Purpur server shows TPS with a clean console (no `TPS from last…` lines every 15 seconds)
- [ ] Performance: clicking Processor, Memory or Game speed opens its detailed chart, hovering shows a readout, and stopping the server replaces the panel with "<name> is stopped" and a Start server button
- [ ] Performance: Task Manager shows one `powershell.exe` child of Blockhost while a server runs and none after all servers stop
- [ ] Auto-restart: with the switch on (Settings, Starting and restarting), ending the server's java.exe in Task Manager shows "Restarting in Ns…" in the header, then the server starts again
- [ ] Auto-restart: "Cancel restart" during the countdown keeps the status at Crashed; after 3 crashes in 10 minutes a toast says it gave up
- [ ] Auto-restart: with the switch off, a killed server stays crashed; a normal Stop never triggers a restart
- [ ] Start on launch: with "Start when Blockhost opens" on, quitting and reopening Blockhost starts the server; if it can't start (e.g. its port is taken), a toast says "<name> didn't start: …"
- [ ] Daily restart: turning on "Restart every day" shows 04:00; setting a time a few minutes ahead warns players in chat 5 minutes, 1 minute and 10 seconds before, then restarts; a stopped server is skipped
- [ ] Idle kick: setting "Kick idle players" to 1 minute writes `player-idle-timeout=1` to server.properties; after a restart an idle player is kicked; 1441 becomes 1440 and 2.5 becomes 3 when leaving the field
- [ ] Tuned start options: with the switch on (Settings, Memory and Java), the console's start line shows Aikar's flags followed by any extra JVM arguments
- [ ] Stop confirmation: with a player online, Stop and Restart in the header ask first (Escape or Cancel keeps it running); with the switch off, or nobody online, they act straight away; Force kill never asks
- [ ] Server listing (Settings): shows a live multiplayer-list preview; choosing a PNG, JPG or WebP icon crops it to 64×64 in the preview
- [ ] Server listing: after saving, the icon replaces the block in the server list and the header, the app takes on its color, and the server folder has `server-icon.png`
- [ ] Server listing: coloring the MOTD with the color and format buttons updates the preview; the counter shows n/59 and warns above 59; after saving, `server.properties` has `motd` with `§` codes
- [ ] Import: New server, "I already have a server folder", Choose folder on an existing Paper folder shows the path and its detected type and version; a folder without a server jar shows "This folder doesn't look like a Minecraft server." and there is no Next button
- [ ] Import: the next step shows the port from server.properties (read-only) and the license box only if eula.txt isn't accepted; "Add server" adds it in place (nothing copied), opens it, and Start reaches Running
- [ ] Import: "Make a new server instead" goes back to the normal steps with the name you had typed
- [ ] Uninstall via Windows Settings removes the app (server folders remain)

## Mods & plugins (multi-source)

- [ ] Paper: chips show Modrinth, Hangar, SpigotMC with counts; toggling a chip re-runs the search.
- [ ] Install one plugin from each site; each says where it is from in the list.
- [ ] A SpigotMC premium result opens its page in the browser instead of installing.
- [ ] An externally hosted SpigotMC result opens the browser instead of installing.
- [ ] A SpigotMC resource that isn't a .jar opens the browser instead of installing.
- [ ] Category "Chat" + text query: SpigotMC chip says "nothing in this category".
- [ ] Open a project: description, links, versions; Install next to a version installs that version.
- [ ] Fabric: no chip row; install a mod with a dependency (e.g. Sodium, which needs Fabric API) and see "Installs these too".
- [ ] Stop the server: turn a mod off (file becomes .jar.disabled) and on again; turning off one that others need asks first.
- [ ] Update all with at least one update available; summary toast appears.
- [ ] Remove a mod whose dependency nothing else needs; leave "Also remove …" ticked; both files gone. Unticked, the dependency stays.
- [ ] The Plugins or Mods tab shows how many updates there are; the filters show counts for Updates, Turned off and Added by hand.
- [ ] With nothing installed, the page says so and "Add plugins" opens the search; going back keeps the search as it was.
- [ ] An item with an update shows an Update button in its row; it is disabled while the server runs.
- [ ] Paper, search "LuckPerms": one row with Modrinth, Hangar and SpigotMC badges and combined downloads; each badge opens that site's page.
- [ ] Two different projects with the same name from different authors show as separate rows.
- [ ] Scrolling the search results keeps the chips, search, category and sort pinned at the top.
- [ ] A project page shows the title, links and an "Install <version>" button in its header.
- [ ] Include betas on: the update check can offer betas.
- [ ] Unplug the network: installed list still shows, with "Couldn't ask … about updates".
- [ ] Restart the server: everything installed loads.

## Layout and look

- [ ] The left side lists every server with its block or icon, its state and how many are online, then New server; the open server is highlighted
- [ ] One row of tabs: Dashboard, Console, Plugins or Mods (with the number of updates; neither for Vanilla), Backups, Databases, Invite, Settings
- [ ] The app's color changes a little with the open server; text stays easy to read on every one
- [ ] Dashboard: Join this server copies each address, Set up opens Invite; Back up now works; a stopped server shows a big Start server button
- [ ] Settings: searching "pvp", "motd" or a key from a YAML file finds it wherever it is; edits in several groups show one bar with the total, and Save changes saves them all
- [ ] Settings: leaving with unsaved changes asks first; an invalid YAML file blocks saving and says which one
- [ ] New server: types are grouped by plugins, mods and plain Minecraft; the suggested name is never one that is taken; Snapshots and builds shows both choices
- [ ] Backups: Restore as a new server suggests a name and port no other server uses
- [ ] Ctrl+Tab and Ctrl+Shift+Tab go through the servers; each keeps its own tab; the app opens on the last one used
- [ ] At 860×600 nothing scrolls sideways and the server list shows only blocks; from 1000px it shows names
- [ ] Tab reaches every control with a visible ring; dialogs keep Tab inside and close with Escape

## Header indicators and crash notifications

- [ ] A running server shows "Running for less than a minute", then "Running for N min" in the header; it resets after a restart
- [ ] With a daily restart set, a running server shows "restarts at HH:MM" in the header; clicking it opens Settings; within 5 minutes of the time it becomes a "restarting in m:ss" countdown
- [ ] Minimize Blockhost and kill the server's Java process: a Windows notification says it crashed (with "will try to restart" when auto-restart is on); clicking it restores the window and opens that server
- [ ] With the window focused, a crash shows no desktop notification

## Control from other programs

- [ ] With "Let programs control it" off everywhere, `blockhost status` says so and `%APPDATA%\Blockhost\control.json` doesn't exist
- [ ] With it on for one server: `status` lists only that server; `start`, `restart` and `stop` answer once it is up or has stopped, and the console says a program asked
- [ ] `blockhost send "<name>" "say Hello"` shows up in the console; another server's name is refused
- [ ] With a player online, `restart` is refused and names them; `--force` restarts anyway
- [ ] Turning the setting off, or quitting Blockhost, removes `control.json`

## Databases

- [ ] Paper server, Databases: "Create database" downloads and sets up MariaDB (progress shown), then shows the database with host 127.0.0.1, port, name, user and a hidden password; Show reveals it, copy buttons copy each field and the JDBC URL
- [ ] Put the details into LuckPerms' `config.yml` (`storage-method: MySQL`, as the card shows), start the server: LuckPerms connects and its tables appear when browsing the database; a table shows its rows 50 per page
- [ ] New password (in the ⋯ menu): the old password stops working, the new one works after updating the plugin config
- [ ] Back up the server, delete a table with LuckPerms stopped, restore the backup: the table and its rows are back
- [ ] While the database engine can't start (the Databases tab shows the error), backing up a server with databases fails; after Try again starts the engine, the backup works
- [ ] Close Blockhost with the engine running: no mariadbd.exe left in Task Manager; reopen and the server's databases still work
- [ ] Settings, Delete server on a server with databases: "Also delete its database" (or "its N databases") is shown unticked; ticked, the databases disappear from MariaDB; unticked, they are kept
