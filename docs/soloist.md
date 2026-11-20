# Spotify Soloist: the PC's Spotify player

The hub's `spotify.pc` player is **Spotify Soloist**, Spotify's official headless Connect
player (Linux x86_64, AArch64 or ARMv7; it plays through PipeWire). Spotify refuses audio
to librespot-based players.

Soloist belongs to the `spotify` plugin. A Spotify connection (one Spotify account) lists
the Soloist players to run, and the hub runs one Soloist per player as that connection's
process (§5.6 of `architecture.md`): a transient systemd user unit,
`shelter-spotify-<player>.service` (`shelter-<connection>-<player>.service` for a second
Spotify connection). The unit outlives hub restarts and deploys, so the music does not
stop. The hub drives each player over Soloist's local WebSocket: its state comes from
Soloist's events, and play, pause, next, previous, seek, volume, shuffle, repeat, queue and
activate go over the socket. The Web API does the library, browse, search and other
Connect devices (a phone).

Docs: https://developer.spotify.com/documentation/soloist

## Set up (on the machine that plays the sound)

1. **Install Soloist.** Download
   `https://soloist-builds.spotifycdn.com/soloist_release_<arch>.tar.gz` (`x86_64`, `arm64`
   or `arm32`), extract it, and run `install -m 755 soloist ~/.local/bin/soloist`.
2. **Get an API key** at https://developer.spotify.com/dashboard/soloist (a Premium
   account).
3. **Set the Spotify connection** in the app: Settings → Connections → Spotify. The fields
   for Soloist:

   | Field | Value |
   |---|---|
   | `soloist_api_key` | the key from step 2; a secret, kept in the hub's database |
   | `players` | `[{"id": "pc", "name": "PC"}]` |
   | `soloist_binary` | default `~/.local/bin/soloist` |
   | `other_devices` | default on: a phone running Spotify shows as a player |

   In a player, `id` is the entity's local id (`pc` gives `spotify.pc`) and `name` is the
   device name in Spotify. Optional per player: `data_dir`, and `pipewire_device` (a
   PipeWire node to play to).

   The first player uses Soloist's own data directory (`~/.local/share/soloist`), so a
   Soloist that was paired before keeps its login. Each further player gets
   `~/.local/share/soloist-<id>`.

   When the connection is saved, the hub starts `shelter-spotify-pc.service`. It runs
   Soloist with `--device-name PC --data-dir ~/.local/share/soloist --ws 127.0.0.1:0`.
   Soloist picks a free port and writes it to `<data-dir>/ws.port`, where the hub (and
   `soloist ctl`) find it.
4. **Pair once.** In Spotify on a phone on the same network, pick the device ("PC"). Until
   then the connection's health says "pair it once: pick 'PC' in the Spotify app on your
   phone", and the player is unavailable.

Soloist takes its API key only as `--api-key`. The hub passes the key to the unit in its
environment, and a shell puts it on Soloist's command line, so the key is not in the
unit's definition; it is still in Soloist's command line, which this user (and other local
users, unless `/proc` has `hidepid`) can read. The WebSocket has no authentication: the hub
starts it on 127.0.0.1 only.

Look at it with:

```sh
systemctl --user status shelter-spotify-pc.service
journalctl --user -u shelter-spotify-pc.service -f
~/.local/bin/soloist ctl status                                 # the first player
~/.local/bin/soloist ctl -D ~/.local/share/soloist-den status   # another one
```

Switching the connection off or removing it stops its Soloists. Saving a change to a
player, the key or the program restarts that player. A hub restart leaves them running.

A unit named `shelter-spotify-pc.service` that this hub did not start (v1's) is refused
with "exists, but this hub did not start it". Stop that unit first (`docs/cutover.md`).

## Updates (builds expire after 90 days)

Each build stops with exit code 10 ninety days after it was built; its log says "client
expires in N days" at start. The hub does not restart it after that exit, and the Spotify
connection's health says "pc: Soloist's build expired: install a new one". To update:

1. Download and install the new build (step 1 above).
2. If the player already stopped: switch the Spotify connection off and on in Settings →
   Connections, which starts it again. If it still runs the old build:
   `systemctl --user restart shelter-spotify-pc.service`.

No updater installs builds unattended: that is the owner's call.

## Notes

- The sound is a PipeWire stream named "Spotify", so `audio.set_output` moves it with
  everything else.
- The socket cannot start a playlist or album at one of its tracks, nor play an artist;
  the hub sends those to the player's Connect device through the Web API.
- A Soloist on another machine (a Pi in another room) is not run by this hub; it shows up
  as a plain Connect device through the Web API.
