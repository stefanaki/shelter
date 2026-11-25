# Cutover: v2 to v3 on the home

A record: this checklist ran on the home on 2026-11-25, and every check passed.
`shelter import-v2` was removed after the cutover; commit `08318ea` has it. "If it goes
wrong" still holds while the backup in `~/shelter-before-v3` is kept.

The checklist for the day v3 replaces v2 on the hub machine. The architecture §10 says what
moves and how. Run each step in order; do not go to the next one until the step's check
holds. The paths are the defaults: `~/.config/shelter/config.toml` and
`~/.local/share/shelter/` (the data folder, with `shelter.db`).

## Before the day

1. Every slice of `docs/plan.md` before 39b is done, slice 34 (the player and the TV app)
   and slice 38 (the audit) by name. `docs/parity.md` lists each function of v2 and where
   v3 has it.
2. `v3` passes `make check`, and `make help` lists `deploy`, `tv` and `tv-install`.
3. Note what the home has now, to compare after: the connections in Settings and their
   status, the automations and scenes, the number of conversations in the chat, the
   phones that get notifications, the TV app's start, a camera on the TV.

## Rehearse on a copy

v2 keeps running while you rehearse. The rehearsal does not start a hub: a second hub would
reach the home's devices and run the automations beside v2's.

Run the rehearsal's steps in one shell: they share `umask` and `$rehearsal`.

1. Copy the home into a private folder. The hub machine has no `sqlite3` program, so
   Python copies the database through SQLite's online backup, read-only, while v2 runs:

   ```sh
   umask 077
   rehearsal="$XDG_RUNTIME_DIR/shelter-cutover"
   mkdir -m 700 -p "$rehearsal/config" "$rehearsal/data"
   cp ~/.config/shelter/config.toml "$rehearsal/config/"
   python3 -c 'import sqlite3,sys; s=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True); d=sqlite3.connect(sys.argv[2]); s.backup(d); d.close(); s.close()' \
     ~/.local/share/shelter/shelter.db "$rehearsal/data/shelter.db"
   ```

2. In a v3 checkout, import the copy. `v3` is checked out in a worktree already, so the
   new one is detached. From the hub's checkout:
   `git worktree add --detach ~/dev/shelter-cutover v3`, then
   `cd ~/dev/shelter-cutover && make install`, then:

   ```sh
   SHELTER_CONFIG_DIR="$rehearsal/config" SHELTER_DATA_DIR="$rehearsal/data" \
   SHELTER_RUNTIME_DIR="$rehearsal/run" uv run shelter import-v2
   ```

3. Read what it says:
   - "nothing was imported": it names each step it cannot map. Change or remove those
     steps in v2's automation editor, then start again at step 1.
   - "left out": a step that is a setup action now (Developer Mode renewal: the lgtv
     connection renews it each day by itself); an automation with only such steps goes.
   - "check": a kept step whose target goes, or a stored connection whose settings v3's
     plugin refuses, or whose plugin is not installed. Fix the step in v2, or note the
     connection to edit in Settings on the day.
4. `rm -rf "$rehearsal"`. Then, from the hub's checkout, not from inside the worktree:
   `git worktree remove ~/dev/shelter-cutover`.

## On the day

1. **Stop v2.** The process units (`shelter-streams-go2rtc`, `shelter-spotify-pc`) outlive
   the hub, so stop them too:

   ```sh
   systemctl --user stop shelter shelter-backup.timer 'shelter-*.service'
   systemctl --user list-units --state=active 'shelter*'
   ```

   The list must be empty.
2. **Back up.** In the hub's checkout, still on v2, with v2 stopped so that nothing it
   writes is lost. The archive goes to its own folder, which the nightly backups do not
   prune:

   ```sh
   mkdir -m 700 ~/shelter-before-v3
   uv run shelter backup --to ~/shelter-before-v3
   ```

   It prints the archive, `~/shelter-before-v3/shelter-<time>.tar.gz`, with `shelter.db`
   and `config.toml`. Keep it until v3 has run for a week.
3. **Switch the checkout to v3.** In the hub's checkout: `git switch --detach v3` (`v3` is
   checked out in another worktree; `main` stays v2 until the day is done), then
   `make install`.
4. **Migrate and import.** `uv run shelter import-v2`. It adds the connections `agent`,
   `media`, `automation` and `notify` with the settings of v2's sections, copies the
   automations and their runs, the conversations and facts, and the push subscriptions,
   migrates the database and drops v2's tables. Check its output as in the rehearsal.
   - If it says "nothing was imported", it changed nothing. Start v2 again
     (`git switch --detach 8a05c5b`, `make install`, `make deploy`), fix the steps it
     names, and start the day again.
   - If it fails with "the import failed after it changed", or is stopped and says "the
     import stopped after it changed", the database is half migrated. Run the restore
     command it prints, which puts back the copy it made
     (`shelter.db.before-import-<time>` in the data folder), then start v2 again as above.
   - Any other error before that one changed nothing either: fix what it names and run it
     again.
   - When it succeeds it prints where that copy is. Keep it with the backup.
5. **Remove v2's sections** from `~/.config/shelter/config.toml`: the import names them
   (`[llm]`, `[agent]`, `[automation]`, `[streams]`, `[screen]`, `[notify]`). The hub refuses
   to start while one is there.
6. **Deploy.** `make deploy`: it builds the shell and the plugin UIs and installs and
   starts the hub and the nightly backup as systemd user services. Check
   `systemctl --user status shelter` and `journalctl --user -u shelter -f` for errors.
7. **Spotify.** The redirect URI is now `[hub] public_url` + `/c/<connection>/oauth`, for
   example `https://hub.example.ts.net/c/spotify/oauth`. Add it to the app in the Spotify
   developer dashboard, then press "Connect your Spotify account" on the connection in
   Settings.
8. **The TV launcher.** `make tv-install HUB_URL=http://<the hub's LAN address>:8080`
   packages the launcher for v3 (`make tv`), installs it on the TV (`TV_DEVICE`, by default
   `lgtv`) and starts it. Check that the TV shows the
   Shelter app and that the hub lists it as a screen.
9. **Check each plugin.** In Settings, every connection is `running` (the agent is stopped
   if v2's `[agent] enabled` was `false`); edit each one the import said to check. For each
   one, use what it does: a light, the weather, the cluster, the news, the TV and its
   remote, the audio outputs, a film from Jellyfin on the TV, Spotify on a player, a camera
   on a phone and on the TV, a scene, an automation's next run, a question to the
   assistant, a test notification.
10. **Check each row of `docs/parity.md`** on the home, and mark it.
11. **Dashboards.** Cards keep their entities, except a screen's: v2's `screen.<id>` is
    v3's `media.<id>`. Add those cards again.

## If it goes wrong

1. Stop v3 and its process units (`shelter-media-go2rtc` among them):

   ```sh
   systemctl --user stop shelter shelter-backup.timer 'shelter-*.service'
   systemctl --user list-units --state=active 'shelter*'
   ```

   The list must be empty.
2. Move v3's database files aside, so no v3 `shelter.db-wal` or `shelter.db-shm` stays
   beside the restored database. The rest of the data folder stays: v2's `[streams]`
   runs `bin/go2rtc` from it and does not download it again.

   ```sh
   failed=~/.local/share/shelter-v3-failed
   mkdir -m 700 "$failed"
   for name in shelter.db shelter.db-wal shelter.db-shm hub.lock; do
     if [ -e ~/.local/share/shelter/"$name" ]; then mv ~/.local/share/shelter/"$name" "$failed/"; fi
   done
   ```

3. Extract the backup: the database into the data folder, `config.toml` (with v2's
   sections) into the config folder.

   ```sh
   archive=$(ls ~/shelter-before-v3/shelter-*.tar.gz)
   tar -xzf "$archive" -C ~/.local/share/shelter shelter.db
   tar -xzf "$archive" -C ~/.config/shelter config.toml
   ```

4. In the hub's checkout: `git switch --detach 8a05c5b` (v2: `main` before the cutover;
   after "After the day", `main` is v3), `make install`, `make deploy`. v2 runs as before.

## After the day

1. Merge `v3` into `main`. `main` is an ancestor of `v3`, so in the hub's checkout
   `git fetch . v3:main` moves it forward (it refuses any other merge), and
   `git switch main` changes no file. v3's documents already replace v2's; v2's stay at
   `8a05c5b`.
2. Remove the hub's `v3` worktrees and branches that are merged.
