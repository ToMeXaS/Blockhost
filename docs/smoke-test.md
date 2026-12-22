# Manual smoke test (packaged build)

Run on a clean Windows 10/11 machine (no Java installed) using `dist/Blockhost-<version>-setup.exe`.

- [ ] Installer runs per-user, creates a desktop shortcut, and the app opens
- [ ] For each type (Vanilla, Paper, Purpur, Fabric, Forge, NeoForge), on its newest stable version:
  - [ ] the wizard creates the server and the install completes
  - [ ] Start reaches Running; `list` returns a reply in the console
  - [ ] the client joins via `localhost:<port>`
  - [ ] Stop reaches Stopped with exit code 0
- [ ] One legacy version (Paper 1.16.5) installs Java 8 and starts
- [ ] Changing `max-players` in Properties is applied after a restart
- [ ] Dashboard, server running: joining shows the player in Online players with their world and session time; Kick (after Confirm) removes them
- [ ] Dashboard: a player opped from the Console shows as "Operator" in Online players
- [ ] Online players on a Forge or NeoForge server fills after a player joins
- [ ] A second server on the same port shows "Port … is already in use" when started while the first runs
- [ ] Closing the window with a running server hides Blockhost to the tray (with a notification the first time) and the server keeps running; clicking the tray icon, or starting Blockhost again, brings the window back
- [ ] The tray icon's menu lists running servers with Open and Stop; Stop asks first while players are online; Quit shows the stop-and-quit dialog, and no java.exe remains afterwards
- [ ] Closing the window with nothing running quits; with "Keep servers running when closed" off, closing shows the stop-and-quit dialog
- [ ] "Start with Windows" on: after signing in, Blockhost is in the tray without a window and servers set to start with it are running; uninstalling removes the startup entry
- [ ] Settings → Minecraft version: a Paper, Fabric, Forge and NeoForge server on an older version each change to a newer one and start; Backups lists a "Before version change" backup
- [ ] Restoring the "Before version change" backup brings back the old version, and the server starts
- [ ] Changing version offline, or with a file in the server folder held open, shows an error and leaves the server on its old version
- [ ] Disconnecting from the network still shows cached version lists with the offline banner
- [ ] Connect tab: turning on "Open on your router (UPnP)" and starting the server shows "Open" and an address; the playit.gg card collapses to "Not needed while your router port is open."
- [ ] Stopping the server closes the router port (check the router's page if possible) and the card goes back to "Start the server to open the port."
- [ ] On a CGNAT or no-router network, the warning shows "Use playit.gg instead", which scrolls to the playit.gg card
- [ ] Connect tab: "Link playit.gg account" opens playit.gg in the browser; accepting there shows the sharing switch in Blockhost
- [ ] Sharing a running Paper server downloads the agent once, shows "Connecting…" then an address; a client on a different network (e.g. phone hotspot) joins with that address
- [ ] Stopping the server greys the address; starting it again shows the same address
- [ ] A server that is not shared is not reachable from outside, even when it uses the same port as a stopped shared server
- [ ] Unlink removes the switch; no playitd.exe remains in Task Manager after the app quits
- [ ] Paper server: the Plugins tab finds and installs a plugin (e.g. LuckPerms); after a restart the console shows it loading
- [ ] Fabric server: installing Chunky (a server-side mod that requires Fabric API) also installs Fabric API; the note names both; after a restart the server starts with both
- [ ] A jar copied into mods/ by hand shows as "from Modrinth" once identified, or "added manually"
- [ ] Remove is disabled while the server runs; after stopping, removing Fabric API warns that Chunky needs it
- [ ] Restyle: Dashboard, Console, Config, Connect and Settings render for a Vanilla, a Paper and a Fabric server; Mods shows for Fabric, Plugins for Paper, neither for Vanilla
- [ ] Restyle: the All servers list shows every server and opens another one, "+ New server" and "All servers" work from the sidebar, and going back to a server reopens the section it was on
- [ ] Restyle: switching servers while on Settings or Config shows the new server's values, and an open delete confirmation or Java-install prompt does not carry over
- [ ] Restyle: Console filters (All / Warnings / Chat) work, ↑/↓ recall earlier commands, and "Jump to latest" appears after scrolling up
- [ ] Restyle: the address copy button copies the playit address when shared and `localhost:<port>` otherwise
- [ ] Restyle: with the network disconnected, the IBM Plex Sans and IBM Plex Mono fonts still render (no fallback fonts)
- [ ] Restyle: at the 860px minimum width the layout has no horizontal scroll and the sidebar is an icon rail; at 1000px and wider it shows labels
- [ ] Restyle: below 1000px, a ready update still shows "Restart to update"
- [ ] Restyle: Force kill appears in the "⋯" menu only after the server has been stopping for 30 seconds
- [ ] Performance: on a running Paper server, the Usage card shows CPU, RAM and TPS tabs with live values (memory as a % with `<used> MB / <RAM> MB` detail); values change every ~5 seconds
- [ ] Performance: the Console shows no `tps` commands or `TPS from last…` replies while stats are polled, and typing `tps` yourself (try several times) still shows the reply
- [ ] Performance: a vanilla 1.21 server shows TPS from `tick query` with a clean console; a vanilla 1.20.1 server's Usage card has no TPS tab
- [ ] Performance: a Purpur server shows TPS with a clean console (no `TPS from last…` lines every 15 seconds)
- [ ] Performance: after ~10 seconds, "Show all" on the Usage card draws the CPU, memory and dashed TPS lines, hovering shows a readout, and stopping the server shows "Start the server to see usage" in the Usage card
- [ ] Performance: Task Manager shows one `powershell.exe` child of Blockhost while a server runs and none after all servers stop
- [ ] Auto-restart: with the switch on (Settings → Behavior), ending the server's java.exe in Task Manager shows "Restarting in Ns…" in the header, then the server starts again
- [ ] Auto-restart: "Cancel restart" during the countdown keeps the status at Crashed; after 3 crashes in 10 minutes a toast says it gave up
- [ ] Auto-restart: with the switch off, a killed server stays crashed; a normal Stop never triggers a restart
- [ ] Start on launch: with "Start when Blockhost opens" on, quitting and reopening Blockhost starts the server; if it can't start (e.g. its port is taken), a toast says "<name> didn't start: …"
- [ ] Daily restart: turning on "Restart every day" shows 04:00; setting a time a few minutes ahead warns players in chat 5 minutes, 1 minute and 10 seconds before, then restarts; a stopped server is skipped
- [ ] Idle kick: setting "Kick idle players" to 1 minute writes `player-idle-timeout=1` to server.properties; after a restart an idle player is kicked; 1441 or 2.5 shows "Enter a number of minutes from 0 to 1440."
- [ ] Optimized JVM flags: with the switch on (Memory, disk & Java), the console's start line shows Aikar's flags followed by any extra JVM arguments
- [ ] Stop confirmation: with a player online, Stop or Restart in the header and Stop on an All servers card ask first (Escape or Cancel keeps it running); with the switch off, or nobody online, they act straight away; Force kill never asks
- [ ] Server listing: the tab row is Dashboard / Console / <content> / Config; Settings starts with a Server listing card showing a live multiplayer-list preview; choosing a PNG, JPG or WebP icon crops it to 64×64 in the preview
- [ ] Server listing: after saving, the icon shows in the page header, server tabs, dashboard and All servers cards; the server folder has `server-icon.png`
- [ ] Server listing: coloring the MOTD with the color and format buttons updates the preview; the counter shows n/59 and warns above 59; after saving, `server.properties` has `motd` with `§` codes
- [ ] Import: New server → "Existing folder" → Choose folder… on an existing Paper folder shows the path and preselects its detected type and version; Build is hidden; a folder without a server jar shows "This folder doesn't look like a Minecraft server." and Next stays disabled
- [ ] Import: step 2 shows the name from the folder, the port from server.properties (read-only) and the EULA box only if eula.txt isn't accepted; "Import server" adds it in place (nothing copied), opens it, and Start reaches Running
- [ ] Import: switching back to "New server" restores the normal three-step flow
- [ ] Uninstall via Windows Settings removes the app (server folders remain)

## Mods & plugins (multi-source)

- [ ] Paper: chips show Modrinth, Hangar, SpigotMC with counts; toggling a chip re-runs the search.
- [ ] Install one plugin from each source; each shows its source badge in Installed.
- [ ] A SpigotMC premium result opens its page in the browser instead of installing.
- [ ] An externally hosted SpigotMC result opens the browser instead of installing.
- [ ] A SpigotMC resource that isn't a .jar opens the browser instead of installing.
- [ ] Category "Chat" + text query: SpigotMC chip says "no matching category".
- [ ] Open a project: description, links, versions; "Install this version" installs that version.
- [ ] Fabric: no chip row; install a mod with a dependency (e.g. Sodium → Fabric API) and see "Will also install".
- [ ] Stop the server: disable a mod (file becomes .jar.disabled), re-enable it.
- [ ] Update all with at least one update available; summary toast appears.
- [ ] Remove a mod whose dependency nothing else needs; accept the cleanup prompt; both files gone.
- [ ] Installed and Browse are tabs; the Installed tab shows the item count and an "N updates" badge when updates exist.
- [ ] With nothing installed, the Installed tab's "Browse" button switches to the Browse tab.
- [ ] An item with an update shows an Update button in its row; it is disabled while the server runs.
- [ ] Paper, search "LuckPerms": one row with Modrinth, Hangar and SpigotMC badges and combined downloads; each badge opens that site's page.
- [ ] Two different projects with the same name from different authors show as separate rows.
- [ ] Scrolling Browse results keeps the chips, search, category and sort pinned at the top.
- [ ] A project page shows the title, links and an "Install <version>" button in its header.
- [ ] Include beta versions on → update check can offer betas.
- [ ] Unplug the network: installed list still shows, with "Couldn't check … for updates".
- [ ] Restart the server: everything installed loads.

## Panel design

- [ ] Sidebar shows Menu (All servers, New server) and, on a server, Server (Backups, Connect, Settings); the active item is blue
- [ ] Server header: "← All servers", name with status pill, facts (type, players, version, RAM), Start (blue) or Restart + Stop (red) and ⋯
- [ ] Tab bar: Dashboard, Console, Plugins/Mods (update badge), Config; Copy address copies; Open folder opens the server folder
- [ ] Header art is visible but faint behind the title and fades out before the cards
- [ ] Dashboard: rename the server from the Server card; change max players (on a running server a toast after saving says it applies after a restart)
- [ ] Console card counts warnings/errors since the last start; "Full log →" opens the Console tab
- [ ] Usage card: CPU / RAM / TPS tabs and hover tooltip; "Show all" shows the three-line chart; stopped server says "Start the server to see usage"
- [ ] Quick tasks: Back up now, Open server folder, Restart (disabled unless the server is running), Open Config, Open Backups
- [ ] Console, Plugins, Config, Backups, Connect and Settings read well in the navy theme
- [ ] Server tabs: opening a server adds a tab (or focuses it); each tab keeps its own section; × and middle-click close; closing the active tab opens its right neighbour (else left, else All servers); + opens All servers; Ctrl+Tab / Ctrl+Shift+Tab cycle; tabs come back after restarting the app; a deleted server's tab disappears; status dots are green when running

## Header indicators and crash notifications

- [ ] A running server shows "Up less than a minute", then "Up N m" in the header; it is hidden while stopped or starting and resets after a restart
- [ ] With a daily restart set, a running server shows "Restarts at HH:MM"; clicking it opens Settings; within 5 minutes of the time it becomes a "Restarting in m:ss" countdown
- [ ] Minimize Blockhost and kill the server's Java process: a Windows notification says it crashed (with "will try to restart" when auto-restart is on); clicking it restores the window and opens that server
- [ ] With the window focused, a crash shows no desktop notification

## Databases

- [ ] Paper server, Databases: "Create database" downloads and sets up MariaDB (progress shown), then shows the database with host 127.0.0.1, port, name, user and a hidden password; Show reveals it, copy buttons copy each field and the JDBC URL
- [ ] Put the details into LuckPerms' `config.yml` (`storage-method: MySQL`, as the card shows), start the server: LuckPerms connects and its tables appear when browsing the database; a table shows its rows 50 per page
- [ ] Reset password: the old password stops working, the new one works after updating the plugin config
- [ ] Back up the server, delete a table with LuckPerms stopped, restore the backup: the table and its rows are back
- [ ] While the database engine can't start (the Databases tab shows the error), backing up a server with databases fails; after Try again starts the engine, the backup works
- [ ] Close Blockhost with the engine running: no mariadbd.exe left in Task Manager; reopen and the server's databases still work
- [ ] Settings → Delete server on a server with databases: "Also delete its databases (N)" is shown unticked; ticked, the databases disappear from MariaDB; unticked, they are kept
