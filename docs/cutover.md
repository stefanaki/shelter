# Cutover: v2 to v3 on the home

The checklist for the day v3 replaces v2 on the hub machine. The architecture §10 says what
moves and how. Run each step in order; do not go to the next one until the step's check
holds. The paths are the defaults: `~/.config/shelter/config.toml` and
`~/.local/share/shelter/shelter.db`.

## Before the day

1. Slice 38 is done: `docs/parity.md` lists each function of v2 and where v3 has it.
2. `v3` passes `make check`.
3. Note what the home has now, to compare after: the connections in Settings and their
   status, the automations and scenes, the number of conversations in the chat, the
   phones that get notifications, the TV app's start, a camera on the TV.

## Rehearse on a copy

v2 keeps running while you rehearse. Nothing here touches the home's files.

1. Copy the home into a scratch folder:

   ```sh
   mkdir -p /tmp/cutover/config /tmp/cutover/data
   cp ~/.config/shelter/config.toml /tmp/cutover/config/
   sqlite3 ~/.local/share/shelter/shelter.db ".backup /tmp/cutover/data/shelter.db"
   ```

2. In a v3 checkout (`git worktree add ../shelter-cutover v3`, then `make install` there),
   import the copy:

   ```sh
   export SHELTER_CONFIG_DIR=/tmp/cutover/config SHELTER_DATA_DIR=/tmp/cutover/data \
          SHELTER_RUNTIME_DIR=/tmp/cutover/run
   uv run shelter import-v2
   ```

3. Read what it says. If it says "nothing was imported", it names each step it cannot
   map: change or remove those steps in v2's automation editor, then start again at step 1.
   A step it "left out" is a setup action now (Developer Mode renewal: the lgtv connection
   renews it each day by itself); an automation with only such steps goes.
4. `unset` the three variables and remove `/tmp/cutover`. Do not serve the copy: its
   connections would reach the home's devices, and its automations would run beside v2's.

## On the day

1. **Back up.** `shelter backup` with v2 (it writes the database and `config.toml` to
   `[backup] path`). Check that the new archive is there. Keep it until v3 has run for a
   week.
2. **Stop v2.** `systemctl --user stop shelter shelter-backup.timer`. Check that
   `systemctl --user list-units 'shelter*'` shows none running.
3. **Switch the checkout to v3.** In the hub's checkout: `git fetch`, `git switch v3`,
   `make install`.
4. **Migrate and import.** `uv run shelter import-v2`. It migrates the database, adds the
   connections `agent`, `media`, `automation` and `notify` with the settings of v2's
   sections, copies the automations and their runs, the conversations and facts, and the
   push subscriptions, and drops v2's tables. Check its output as in the rehearsal. If it
   refuses, nothing was written: start v2 again (`git switch main`, `make deploy`), fix the
   steps it names, and start the day again.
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
8. **The TV launcher.** `make tv HUB_URL=http://<the hub's LAN address>:8080` packages the
   launcher for v3, installs it on the TV and starts it. Check that the TV shows the
   Shelter app and that the hub lists it as a screen.
9. **Check each plugin.** In Settings, every connection is `running` (the agent is stopped
   if v2's `[agent] enabled` was `false`). For each one, use what it does: a light, the
   weather, the cluster, the news, the TV and its remote, the audio outputs, a film from
   Jellyfin on the TV, Spotify on a player, a camera on a phone and on the TV, a scene, an
   automation's next run, a question to the assistant, a test notification.
10. **Check each row of `docs/parity.md`** on the home, and mark it.
11. **Dashboards.** Cards keep their entities, except a screen's: v2's `screen.<id>` is
    v3's `media.<id>`. Add those cards again.

## If it goes wrong

1. `systemctl --user stop shelter shelter-backup.timer`.
2. Restore the backup: put its `shelter.db` and `config.toml` back in their folders (stop
   first, so no hub writes the database meanwhile).
3. `git switch main`, `make install`, `make deploy`: v2 runs as before.

## After the day

1. Merge `v3` into `main`. `docs/architecture-v3.md` and `docs/plan-v3.md` replace
   `docs/architecture.md` and `docs/plan.md`, and `CLAUDE.md` names them.
2. Remove the hub's `v3` worktrees and branches that are merged.
