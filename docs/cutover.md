# Cutover: from v1 to v2

The steps that switch the home from v1 (`~/dev/shelter`) to v2 (`~/dev/shelter-v2`), in
order. This is slice 22b in `plan.md`. v2 starts with an empty database (D17): connections,
automations, pairings and push subscriptions are set up again. Plan about two hours. The
music and the webcam stop for a few minutes in part 2.

Both hubs use the same places: `shelter.service`, port 8080, go2rtc's ports 1984, 8554 and
8555, `~/.config/shelter/` and `~/.local/share/shelter/`. They cannot run side by side.

## Status on 2026-11-21

Checked read-only on the live machine, without the owner:

- v1 is stopped. No process runs from `~/dev/shelter`. v1's database and config are in
  `~/shelter-v1/`.
- v2 runs the home. `shelter.service` runs `~/dev/shelter-v2/.venv/bin/shelter serve`.
  `shelter-spotify-pc.service` and `shelter-streams-go2rtc.service` carry v2's unit
  description `(hub a1aa7f89, spec …)`. `shelter-backup.timer` next runs on 2026-11-22
  at 03:37.
- `~/.config/shelter/config.toml` is `~/shelter-v2-config.toml`, mode 600. Linger is on.
  `tailscale serve` sends the tailnet URL to port 8080; `/` and `/tv/` return 200 on it
  and on 127.0.0.1:8080.
- Paired owners: the LG TV, one Android phone and the Linux PC. That phone has a push
  subscription.
- Eight connections: weather, lgtv, k8s, jellyfin, tapo, pipewire, spotify, webcam. Each
  one's stored settings validate against main's settings models. Tapo is one account
  connection: `tapo_2` is gone, and the journal shows both lights under `tapo`.
- No automations.

Done with the owner on 2026-11-21: steps 1–4 below. `make deploy` restarted the hub at
12:23 on current main, and the journal shows both lights under `tapo`. Spotify needed its
dashboard to list v2's redirect URI, `<public_url>/api/oauth/spotify/callback` (v1 used
`/api/plugins/spotify/oauth/callback`); after that the login worked. `[backup] path` is
`~/backups/shelter-v2`, and `shelter backup` wrote its first archive there. Steps 5 and 6
are open.

The owner's steps, in order:

1. **Restart onto current main.** The hub started at 04:30 on older code. In
   `~/dev/shelter-v2`: `make deploy`.
2. **Tapo: one account connection.** Already done (above). In Settings → Connections,
   check that `tapo` shows both lights.
3. **Reconnect Spotify** in Settings → Connections. Its refresh token predates the
   `user-library-modify` scope (d0f9025), so saving to the library fails until then. After
   step 1 the connection's health says "connect the Spotify account again to allow
   user-library-modify".
4. **Set `[backup] path`** in `config.toml` to a new folder that exists. It is unset: the
   timer logs "backups are off". `shelter backup` reads the file each run, so no restart.
5. **The rest of part 3:** pair any other phone, and a guest for the guest checks in
   part 4 (Tapo, Kubernetes); send the test notification from the phone (3.4); add v1's
   automations, if it had any (3.5). Confirm the TV runs the v2 launcher (part 1, step 4).
6. **The device checks** in part 4, each one on the phone or the TV.

## 1. Prepare (v1 keeps running)

1. **Gate.** In `~/dev/shelter-v2`: `make install && make check`, then `make build`.
2. **Back up v1.** `cd ~/dev/shelter/hub && uv run shelter backup`. Copy the archive it
   names somewhere safe.
3. **Note v1's settings** that v2 needs again, from `~/.config/shelter/config.toml` and the
   v1 app (Settings → Connections): `[hub] public_url` and `locale`; `[llm]` base URL, model
   and key; `[streams]` ports and encoder; `[backup] path` and `keep`; the home's latitude
   and longitude; each connection's settings and secrets (Tapo account, LG TV address,
   Jellyfin URL and API key, Spotify client id and Soloist API key, the kubeconfig,
   weather place, webcam device). For each Tapo light, note its address from the Tapo app
   (device settings > Device Info); it is needed only if broadcast misses the light.
4. **Install the v2 launcher on the TV.** `make tv` in `~/dev/shelter-v2` (needs the TV's
   Developer Mode and `ares-setup-device --list` showing `lgtv`; set `HUB_URL=` when the
   LAN address is not the one the Makefile finds). The new launcher opens `/tv/`, which v1
   serves too, so the TV keeps working on v1. v1's launcher probes `/api/health`, which v2
   does not serve: without this step the TV shows "Hub offline" after part 2.
5. **Write v2's config.** Do this in part 2, step 4, not now: v1 reads the same file.
   Prepare it as `~/shelter-v2-config.toml` from `hub/config.example.toml`, with the values
   from step 3:

   ```toml
   [hub]
   public_url = "https://<this pc>.<tailnet>.ts.net"
   locale = "el"

   [llm]
   model = "…"
   api_key = "…"

   [backup]
   path = "/mnt/<share>/shelter-v2"   # a new folder (see below)
   keep = 14

   [automation]
   latitude = 37.98
   longitude = 23.73

   [streams]
   go2rtc = "~/.local/share/shelter/bin/go2rtc"   # v1's copy; not on the user PATH
   ```

   Use a new backup folder: v2's archives have v1's names, so v2 would prune v1's
   archives in a shared folder. The user manager's `PATH` is `/usr/local/bin:/usr/bin`:
   give go2rtc and any other program outside it by full path. `chmod 600` the file.

## 2. Switch

1. **Stop v1 and its units.**

   ```sh
   cd ~/dev/shelter/hub && uv run shelter service uninstall
   systemctl --user list-units --all 'shelter*'
   ```

   `uninstall` stops `shelter.service`, removes it with `shelter-backup.service` and
   `shelter-backup.timer`, and stops the units v1 started: `shelter-spotify-pc.service`
   (Soloist) and `shelter-streams-go2rtc.service` (go2rtc). The listing must show none of
   them. Stop any left with `systemctl --user stop <unit>`. v2 refuses a unit of the same
   name that it did not start, so none may stay.
2. **Check the ports are free:** `ss -ltnp | grep -E ':(8080|1984|8554|8555)\b'` shows
   nothing.
3. **Move v1's files aside** (v2 must start on an empty database):

   ```sh
   mkdir -p ~/shelter-v1
   mv ~/.local/share/shelter/shelter.db* ~/.local/share/shelter/shelter-before-*.db* ~/shelter-v1/
   mv ~/.config/shelter/config.toml* ~/.config/shelter/secrets.toml ~/shelter-v1/
   ```

   Keep `~/.local/share/shelter/bin/go2rtc`.
4. **Put v2's config in place:**
   `install -m 600 ~/shelter-v2-config.toml ~/.config/shelter/config.toml`.
5. **Deploy v2.** In `~/dev/shelter-v2`: `make deploy`. It builds the shell, syncs the
   environment, writes the units and starts `shelter.service` and the backup timer. Watch
   `journalctl --user -u shelter -f`: it says "no owner paired yet".
6. **Linger** is off on this machine, so the hub stops at logout and starts only at login.
   To run it from boot: `loginctl enable-linger`.
7. **Tailscale.** v1 set `tailscale serve --bg 8080`, which tailscaled keeps; v2 listens on
   the same port. Check with `tailscale serve status`. If it is missing:
   `make tailscale`, and set the URL it prints as `[hub] public_url`.

## 3. Pair and set up

1. **The first owner.** Open the hub on the phone (the tailnet URL). It shows a code: run
   `uv run shelter clients approve <code>` in `~/dev/shelter-v2`. If the phone shows the
   old shell, close the app and open it again.
2. **The other devices.** Every phone, and the TV, pairs again: approve each from the
   first phone, or with `shelter clients approve <code> [--role guest]`.
3. **Connections**, in Settings → Connections, with the values from part 1, step 3: Tapo,
   one connection with the account (it finds every light the account can log in to; add a
   light's address to `hosts` only if it does not show up), LG TV (accept the prompt on
   the TV), Jellyfin, Spotify (first add `<public_url>/api/oauth/spotify/callback` to the
   app's redirect URIs in the Spotify dashboard, then connect the account; give the Soloist
   player v1's device name, `[{"id": "pc", "name": "Shelter"}]`, so the phone sees the same
   device),
   PipeWire, Kubernetes, weather, webcam. See `soloist.md` for Soloist.
4. **Push.** v2 has a new VAPID key, so v1's subscriptions are dead. On each owner's phone:
   Settings → Notifications, switch it on (off and on again if it shows on). Send the
   test notification.
5. **Automations and scenes** from v1, again in the Automations page.

## 4. Check by hand

These are the checks earlier slices owe: each was tested against doubles only.

- [ ] Weather: the forecast shows on the phone and on the TV idle screen (9c).
- [ ] Tapo: both lights work from the phone in one connection, also as a guest (10, 23e).
- [ ] LG TV: power, inputs, apps and the remote work from the phone (11).
- [ ] Jellyfin: the library browses with artwork on the phone (12b).
- [ ] Screen: a movie picked on the phone plays on the TV, and its progress reaches
      Jellyfin (13c).
- [ ] Spotify: music plays on the PC from the phone, and the controls work without the
      agent (15b). `soloist ctl status` says logged in: the first player kept Soloist's
      data directory, so no pairing again.
- [ ] Spotify: a phone running Spotify shows as a player (15c).
- [ ] PipeWire: switching between the speakers and the headset works from the phone (16).
- [ ] PipeWire: a headset the hub never paired is added from the Bluetooth page (23f).
- [ ] Kubernetes: the Cluster page shows on the TV as a guest (17d).
- [ ] Webcam: it plays on the phone over WebRTC, then MSE and MJPEG, and on the TV; a
      snapshot saves (18c, and 18b's check against a real go2rtc).
- [ ] Agent: "play a movie and dim the lights" works by voice from the phone (20d).
- [ ] Push: an automation step `notify.push` reaches the owner's phone (21b).
- [ ] Cards on the TV (`make tv`): the light, output, forecast and screen tiles fit their
      shelves; OK opens the light's and the output's detail and the remote reaches every
      control; the idle screen shows the forecast below the clock (27a).
- [ ] LG TV remote: on the phone, each key of the TV's detail acts on the real TV, and
      holding volume up or an arrow repeats until released; on the TV (`make tv`) the TV's
      tile fits its shelf and its detail opens centred (27b).
- [ ] Webcam: on the phone the camera's small card shows a still and the default one plays
      live; the detail's full-screen button fills the screen. On the TV (`make tv`) the
      camera's page shows the whole picture on screen, and OK on it fills the app until
      Back (27c).
- [ ] Kubernetes: against the real cluster, the Cluster page shows its numbers, both charts
      with a legend per namespace, the alerts and the unhealthy pods; on the phone a wide
      table scrolls sideways inside its card only. On the TV (`make tv`) the charts draw,
      and the remote moves between the charts and tables and brings each into view (27d).
- [ ] Every screen on the real TV (`make tv`), once, as Playwright draws it at 1920×1080
      (`web/e2e/*tv.spec.ts`): pairing with its QR code, idle, home and each tile's detail,
      the player, and the Spotify, Jellyfin, Automations and Cluster pages. Spotify's search:
      OK on the field opens the keyboard, the arrows stay in the field while typing, and
      the keyboard's OK sends it. On the Automations page OK on an automation opens its
      editor. Nothing is cut off or misplaced; Geist draws the text (30b).
- [ ] Processes outlive a deploy: `systemctl --user restart shelter` while music plays;
      the music keeps playing, and the journal shows no new start of
      `shelter-spotify-pc.service`. Seen on 2026-11-21: the hub restarted 19 times after
      its start at Nov 20 13:12:54, and Soloist (13:12:54) and go2rtc (13:12:59) ran
      through each with no new start. The music is still to check.
- [ ] Backup: `uv run shelter backup` writes an archive into the new folder;
      `systemctl --user list-timers shelter-backup.timer` shows the next run. The timer
      shows its next run; the archive waits for `[backup] path`.
- [ ] The hub restarts after a failure: `systemctl --user kill -s KILL shelter`; it is
      back within 5 s.

## 5. Finish

When every check passes, mark 22b done in `plan.md`. Keep `~/shelter-v1/` and v1's backup
archives for a while; delete them later by hand.

## Roll back

If v2 cannot run the home:

```sh
cd ~/dev/shelter-v2 && uv run shelter service uninstall   # stops v2 and its processes
mkdir -p ~/shelter-v2-failed && mv ~/.local/share/shelter/shelter.db* ~/.config/shelter/config.toml ~/shelter-v2-failed/
mv ~/shelter-v1/shelter.db* ~/.local/share/shelter/
mv ~/shelter-v1/config.toml ~/shelter-v1/secrets.toml ~/.config/shelter/
cd ~/dev/shelter && make deploy
```

v1 starts its Soloist and go2rtc units again. The v2 launcher on the TV works with v1.
Phones paired to v2 pair again with v1.
