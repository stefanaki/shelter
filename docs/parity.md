# Parity: v2 to v3

This is the audit of slice 38a (`docs/plan.md`, rule 2): every section of v2's
`docs/architecture.md` and `docs/ui.md`, every v2 test file and every v2 e2e spec, as they
are at `8a05c5b` (`main` before the cutover), matched to the v3 code and test that covers
it. A row is open only while its function has no v3 test and no row in the architecture
§11. No row is open. §6 is the audit of slice 38c: each decision and section of
`docs/architecture.md` against the v3 code.

On the home (the cutover's checklist, "Check each row"), the rows to check by hand are those of
§1 and §2: each is a function a person, the agent or a plugin uses. `make check` runs the
tests of §3 and §5.
The owner checked these rows on the home on 2026-11-25; all passed.

A v2 document or file is read at that commit, for example
`git show 8a05c5b:docs/architecture.md` or `git show 8a05c5b:hub/tests/test_hub.py`. A v2
test case is matched in one of two ways:

- **By name.** A v3 test has the same name. Most ported tests kept theirs.
- **By hand.** §5 lists every other case: the v3 test of its behaviour, or the row of the
  architecture §11 that removes it.

The §11 rows are named in §5 by these short names:

| Short name | §11 row |
|---|---|
| EntityType | `EntityType`, `Entity` record, `EntityHandle`, `capabilities`, `options`, `ranges` |
| Contract | `Contract`, `@default`, hub-only methods, `Ref`, "the first `Ref` is the target" |
| connection argument | Per-plugin operation ids, the implicit `connection` argument |
| `single` | `Scope`, the basic and advanced tiers, `single`, `hub_database` |
| contract types in core | Contract types in core |
| hub media | Hub `media.py`, `http/media.py`, `video/`, `http/video.py`, `self.streams`, the `video` type, `screen.watch` |
| OAuth | Hub `oauth.py`, `http/oauth.py`, the `OAuth` base, `connections.oauth_start` |
| plugin JSON routes | Plugin JSON routes |
| `pages()` | `pages()`, `Page`, pages on the wire |
| unused | A row of "Not carried over: unused in v2" |

## 1. v2's `docs/architecture.md`

| v2 section | v3 architecture | v3 code | v3 tests |
|---|---|---|---|
| §1 Why v2 | §1 Why v3 | — | — |
| §2 D1 Rewrite allowed; Python, pydantic, FastAPI | V18 | `packages/sdk/`, `apps/hub/` | the whole gate |
| §2 D2 In-process trusted plugins | §2, kept | `apps/hub/src/shelter/discovery.py` | `apps/hub/tests/test_discovery.py` |
| §2 D3 Many connections per plugin | §2, kept | `apps/hub/src/shelter/supervisor/` | `apps/hub/tests/test_connections.py`, `apps/hub/tests/test_catalog.py` |
| §2 D4 Plugins ship their UI | V15, §8 | `apps/web/src/host/`, `packages/ui/vite.ts` | `apps/web/src/host/*.test.tsx`, `packages/ui/vite.test.ts` |
| §2 D5 uv workspace, core only | V4, §3; plugins import core and interfaces | `pyproject.toml` | `scripts/check_layers.py` |
| §2 D6 One package with the contract types | V4: interface packages | `packages/media/` | `packages/media/tests/` |
| §2 D7 No fakes | §2, kept; §9 | doubles in tests only | `scripts/check_layers.py` |
| §2 D8 Storage by who writes it | V10, §5.7 | `apps/hub/src/shelter/config.py`, `apps/hub/src/shelter/db/` | `apps/hub/tests/test_config.py`, `apps/hub/tests/test_database.py` |
| §2 D9 Operation ids per plugin | V6, §4.3: ids per type; §11 connection argument | `packages/sdk/src/shelter_core/specs.py` | `packages/sdk/tests/test_plugin.py`, `apps/hub/tests/test_operations.py` |
| §2 D10 Guest visibility per entity | §2, kept | `apps/hub/src/shelter/registry/`, `apps/hub/src/shelter/sessions/` | `apps/hub/tests/test_ws.py`, `apps/hub/tests/test_admin_ops.py` |
| §2 D11 No plugin events | V8 | `packages/sdk/src/shelter_core/events.py` | `packages/sdk/tests/test_entities.py`, `apps/hub/tests/test_ws.py` |
| §2 D12 JSON over the WebSocket only | §2, kept; §5.4 | `apps/hub/src/shelter/sessions/`, `apps/hub/src/shelter/http/` | `apps/hub/tests/test_ws.py`, `apps/hub/tests/test_routes.py` |
| §2 D13 One model for plugins and built-ins | V2, V14; §11 `single` | `plugins/agent`, `media`, `automation`, `notify` | each plugin's tests |
| §2 D14 Scenes are automations without a trigger | §2, kept; §7.3 | `plugins/automation/` | `plugins/automation/tests/test_automation.py` |
| §2 D15 Step arguments reference the trigger | §2, kept; §7.3 | `plugins/automation/` | `plugins/automation/tests/test_automation_triggers.py` |
| §2 D16 systemd user units only | §2, kept; §5.6 | `apps/hub/src/shelter/processes/` | `apps/hub/tests/test_processes.py` |
| §2 D17 v2 starts with an empty DB | V18: the tables stay; §10: `shelter import-v2` moved v2's sections and tables into connections and the store once, at the cutover, and is removed since | `apps/hub/src/shelter/db/` | `apps/hub/tests/test_database.py` |
| §2 D18 Several triggers | §2, kept | `plugins/automation/` | `plugins/automation/tests/test_automation_triggers.py` |
| §2 D19 Every agent tool from the start | §2, kept; §7.1 | `plugins/agent/` | `plugins/agent/tests/test_agent.py` |
| §2 D20 The agent's snapshot and `state` tool | §2, kept; §4.2 Summary | `plugins/agent/` | `plugins/agent/tests/test_snapshot.py` |
| §3 The shape, repo layout | §3 | the repository | `scripts/check_layers.py` |
| §4.1 Plugin and Connection | §4.1 | `packages/sdk/src/shelter_core/plugin.py`, `connection.py` | `packages/sdk/tests/test_plugin.py`, `packages/sdk/tests/test_connection.py` |
| §4.2 Entity types are state models | §4.2; §11 EntityType | `packages/sdk/src/shelter_core/entities.py`, `state.py` | `packages/sdk/tests/test_entities.py`, `packages/sdk/tests/test_values.py` |
| §4.3 Operations | §4.3 | `packages/sdk/src/shelter_core/operations.py`, `specs.py` | `packages/sdk/tests/test_operations.py` |
| §4.4 Contracts | §4.3, §4.4, §6; §11 Contract | `packages/media/`, `apps/hub/src/shelter/operations/` | `packages/sdk/tests/test_interface_typing.py`, `apps/hub/tests/test_proxies.py`, `packages/media/tests/` |
| §4.5 Pages | §8 Pages; §11 `pages()` | `packages/ui/vite.ts`, `apps/hub/src/shelter/uis.py` | `apps/hub/tests/test_plugin_uis.py`, `packages/ui/vite.test.ts` |
| §4.6 OAuth | §4.7; §11 OAuth | `packages/sdk/src/shelter_core/oauth.py` | `packages/sdk/tests/test_oauth.py`, `plugins/spotify/tests/test_spotify.py` |
| §4.7 The advanced tier | §4.4 the hub door; §11 `single` | `apps/hub/src/shelter/supervisor/door.py` | `apps/hub/tests/test_door.py`, `apps/hub/tests/test_catalog.py` |
| §5.1 Connections | §5.1 | `apps/hub/src/shelter/supervisor/` | `apps/hub/tests/test_supervisor.py`, `apps/hub/tests/test_connections.py` |
| §5.2 Operations | §5.3 | `apps/hub/src/shelter/operations/` | `apps/hub/tests/test_operations.py`, `apps/hub/tests/test_catalog.py` |
| §5.3 State and how changes travel | §5.2 | `apps/hub/src/shelter/registry/` | `apps/hub/tests/test_registry.py`, `apps/hub/tests/test_persister.py` |
| §5.4 Clients and the wire protocol | §5.4 | `apps/hub/src/shelter/sessions/`, `channels/`, `http/` | `apps/hub/tests/test_ws.py`, `apps/hub/tests/test_outbox.py`, `apps/hub/tests/test_channels.py` |
| §5.5 Auth | §5.5, unchanged | `apps/hub/src/shelter/auth/` | `apps/hub/tests/test_pairing.py`, `apps/hub/tests/test_clients.py` |
| §5.6 Processes | §5.6, unchanged | `apps/hub/src/shelter/processes/` | `apps/hub/tests/test_processes.py`, `apps/hub/tests/test_supervisor_processes.py` |
| §5.7 Streams | §6 `StreamSource`, §7.2 the engine; §11 hub media | `plugins/media/src/shelter_media_plugin/` | `plugins/media/tests/test_live.py`, `plugins/media/tests/test_go2rtc.py` |
| §5.8 Agent | §7.1 | `plugins/agent/` | `plugins/agent/tests/` |
| §6.1 Automations | §7.3 | `plugins/automation/` | `plugins/automation/tests/`, `plugins/automation/ui/src/` |
| §6.2 Streams | §7.2 | `plugins/media/` | `plugins/media/tests/test_live.py` |
| §6.3 Screen | §7.2 | `plugins/media/src/shelter_media_plugin/screen/` | `plugins/media/tests/test_screen*.py`, `apps/tv/app/src/` |
| §6.4 Push | §7.4 | `plugins/notify/` | `plugins/notify/tests/` |
| §7 Storage | §4.6, §5.7 | `apps/hub/src/shelter/db/` | `apps/hub/tests/test_store.py`, `apps/hub/tests/test_database.py` |
| §7 Deploy | §5.7: backup, the service and Tailscale as v2; every v2 `Makefile` target is back (`deploy`, `tv`, `tv-install` among them) | `apps/hub/src/shelter/backup.py`, `service.py`, `tailscale.py`, `Makefile` | `apps/hub/tests/test_backup.py`, `apps/hub/tests/test_service.py` |
| §8 Testing | §9 | `plugins/media/tests/live_doubles.py` | `scripts/check_layers.py` |
| §9 What goes away from v1 | — (v1 was replaced by v2) | — | — |
| §10 Next | — (replaced by `docs/plan.md`) | — | — |

## 2. v2's `docs/ui.md`

v3 edits `docs/ui.md` in place (the architecture §8); each section below is its own
section there.

| v2 section | v3 code | v3 tests |
|---|---|---|
| §1 Why, §2 Decisions U1–U20 | `apps/web/`, `packages/ui/`, `packages/media/` | `apps/web/scripts/check-styling.test.ts`, `scripts/theme.test.ts` |
| §4 Tokens | `packages/ui/src/theme.css` | `scripts/theme.test.ts` |
| §5 Layout rules | `packages/ui/src/components/` | `apps/web/scripts/check-styling.test.ts`, `apps/web/e2e/*.spec.ts` (screenshots) |
| §6 Components | `packages/ui/src/components/`; media ones in `packages/media/src/components/` (V16) | `packages/ui/src/components/**/*.test.tsx`, `packages/media/src/components/*.test.tsx` |
| §7 Plugin UIs | `packages/ui/src/plugin-ui.ts`, `apps/web/src/host/` (V15) | `apps/web/src/host/Slot.test.tsx`, `packages/ui/vite.test.ts` |
| §8.1 Frame and navigation | `apps/web/src/mobile/`, `apps/web/src/core/router.ts` | `apps/web/src/mobile/Shell.test.tsx`, `apps/web/e2e/shell.spec.ts` |
| §8.2 The dashboard | `apps/web/src/dashboard/` | `apps/web/src/dashboard/*.test.ts`, `apps/web/e2e/dashboard.spec.ts` |
| §8.3 Cards | `apps/web/src/host/CardFrame.tsx`, `Slot.tsx` | `apps/web/src/host/CardFrame.test.tsx`, `apps/web/e2e/cards.spec.ts` |
| §8.4 The TV | `apps/tv/app/`, `apps/tv/launcher/` | `apps/tv/app/src/*.test.ts*`, `apps/tv/launcher/launcher.test.js` |
| §8.5 Settings and forms | `apps/web/src/mobile/settings/`, `packages/ui/src/forms/` | `apps/web/src/mobile/settings/*.test.tsx`, `packages/ui/src/forms/*.test.tsx`, `apps/web/e2e/settings.spec.ts` |
| §8.6 The player | `apps/web/src/player/` | `apps/web/src/player/*.test.ts*`, `apps/web/e2e/player.spec.ts` |
| §9 Chat | `apps/web/src/chat/` | `apps/web/src/chat/Chat.test.tsx`, `apps/web/e2e/chat.spec.ts` |
| §10.1 What the UI needs from the hub | `packages/media/` (`Library`, `Player`) | `packages/media/tests/test_media.py` |
| §10.2 Pages | `plugins/jellyfin/ui/`, `plugins/spotify/ui/` | their `ui/src/*.test.tsx`, `apps/web/e2e/jellyfin.spec.ts`, `apps/web/e2e/spotify.spec.ts` |
| §10.3 Cards | `packages/media/src/` | `packages/media/src/ui.test.tsx`, `packages/media/src/components/PlayerCard.test.tsx` |
| §11 LG TV | `plugins/lgtv/ui/` | `plugins/lgtv/ui/src/*.test.tsx` |
| §12 Testing | `apps/web/e2e/` | `apps/web/e2e/*.spec.ts` |

## 3. v2's tests and e2e specs

One row per v2 test file and e2e spec. "Cases" counts its test functions; "by hand" those
that §5 matches; "§11" those of them that a §11 row removes. The others carry their name
into the v3 files named. A `test.each` or `it.each` counts once. In all: 1,879 cases, 1,564
by name and 315 by hand.

The v2 test helpers (`hub/tests/conftest.py`, `fake_systemd.py`, `form_nodes.py`,
`live.py`, `scripted.py`) hold no test of their own; v3 has its own harness
(`apps/hub/tests/live.py`, each plugin's `tests/`).

| v2 file | v3 tests | Cases | By hand | §11 |
|---|---|---|---|---|
| `core/tests/test_audio.py` | `packages/media/tests/test_audio.py` | 4 | 1 | 0 |
| `core/tests/test_automation.py` | `plugins/automation/tests/test_automation.py` | 2 | 2 | 1 |
| `core/tests/test_contract_typing.py` | `packages/sdk/tests/test_interface_typing.py` | 1 | 0 | 0 |
| `core/tests/test_entities.py` | `packages/sdk/tests/test_entities.py`, `packages/sdk/tests/test_values.py`, `packages/sdk/tests/test_operations.py`, `packages/sdk/tests/test_settings.py` | 30 | 26 | 11 |
| `core/tests/test_errors.py` | `packages/sdk/tests/test_errors.py` | 5 | 1 | 0 |
| `core/tests/test_forms.py` | `packages/sdk/tests/test_forms.py`, `packages/sdk/tests/test_plugin.py` | 14 | 0 | 0 |
| `core/tests/test_media.py` | `packages/media/tests/test_media.py`, `plugins/media/tests/test_screen.py` | 28 | 8 | 0 |
| `core/tests/test_oauth.py` | `packages/sdk/tests/test_oauth.py` | 3 | 2 | 2 |
| `core/tests/test_operations.py` | `packages/sdk/tests/test_operations.py`, `apps/hub/tests/test_catalog.py` | 39 | 25 | 4 |
| `core/tests/test_plugin.py` | `packages/sdk/tests/test_plugin.py`, `packages/sdk/tests/test_connection.py`, `apps/hub/tests/test_supervisor.py` | 26 | 20 | 8 |
| `core/tests/test_settings.py` | `packages/sdk/tests/test_settings.py` | 12 | 0 | 0 |
| `core/tests/test_smoke.py` | `packages/sdk/tests/test_smoke.py` | 1 | 1 | 0 |
| `core/tests/test_topics.py` | `packages/sdk/tests/test_topics.py` | 6 | 0 | 0 |
| `core/tests/test_tv.py` | `packages/media/tests/test_tv.py`, `packages/media/tests/test_audio.py` | 5 | 1 | 0 |
| `core/tests/test_video.py` | `packages/media/tests/test_stream_source.py` | 3 | 2 | 2 |
| `hub/src/shelter/automation/ui/src/describe.test.ts` | `plugins/automation/ui/src/describe.test.ts` | 5 | 0 | 0 |
| `hub/src/shelter/automation/ui/src/editor.test.tsx` | `plugins/automation/ui/src/editor.test.tsx` | 6 | 4 | 0 |
| `hub/src/shelter/automation/ui/src/index.test.tsx` | `plugins/automation/ui/src/index.test.tsx` | 11 | 0 | 0 |
| `hub/src/shelter/automation/ui/src/when.test.tsx` | `plugins/automation/ui/src/when.test.tsx` | 8 | 0 | 0 |
| `hub/src/shelter/screen/ui/src/index.test.tsx` | `packages/media/src/screen.test.tsx` | 4 | 2 | 0 |
| `hub/tests/test_admin_ops.py` | `apps/hub/tests/test_admin_ops.py` | 10 | 3 | 0 |
| `hub/tests/test_admin.py` | `apps/hub/tests/test_admin_socket.py` | 10 | 0 | 0 |
| `hub/tests/test_advanced.py` | `apps/hub/tests/test_catalog.py`, `apps/hub/tests/test_door.py`, `apps/hub/tests/test_connection_channels.py`, `plugins/media/tests/test_screen.py` | 10 | 9 | 0 |
| `hub/tests/test_agent_channel.py` | `plugins/agent/tests/test_channel.py` | 11 | 0 | 0 |
| `hub/tests/test_agent_llm.py` | `plugins/agent/tests/test_llm.py` | 14 | 0 | 0 |
| `hub/tests/test_agent.py` | `plugins/agent/tests/test_agent.py`, `plugins/agent/tests/test_channel.py` | 13 | 1 | 0 |
| `hub/tests/test_agent_snapshot.py` | `plugins/agent/tests/test_snapshot.py` | 7 | 0 | 0 |
| `hub/tests/test_agent_store.py` | `plugins/agent/tests/test_store.py` | 9 | 0 | 0 |
| `hub/tests/test_automation_editor.py` | `plugins/automation/tests/test_automation_editor.py` | 7 | 2 | 0 |
| `hub/tests/test_automation_page.py` | `plugins/automation/ui/src/index.test.tsx` | 2 | 2 | 0 |
| `hub/tests/test_automation.py` | `plugins/automation/tests/test_automation.py` | 20 | 1 | 0 |
| `hub/tests/test_automation_thresholds.py` | `plugins/automation/tests/test_automation_thresholds.py` | 4 | 1 | 0 |
| `hub/tests/test_automation_triggers.py` | `plugins/automation/tests/test_automation_triggers.py` | 16 | 1 | 0 |
| `hub/tests/test_backup.py` | `apps/hub/tests/test_backup.py` | 4 | 0 | 0 |
| `hub/tests/test_clients.py` | `apps/hub/tests/test_clients.py` | 6 | 0 | 0 |
| `hub/tests/test_config.py` | `apps/hub/tests/test_config.py`, `plugins/agent/tests/test_settings.py` | 7 | 2 | 0 |
| `hub/tests/test_connections.py` | `apps/hub/tests/test_connections.py`, `apps/hub/tests/test_supervisor.py` | 26 | 10 | 4 |
| `hub/tests/test_database.py` | `apps/hub/tests/test_database.py`, `apps/hub/tests/test_store.py` | 10 | 4 | 0 |
| `hub/tests/test_discovery.py` | `apps/hub/tests/test_discovery.py`, `apps/hub/tests/test_catalog.py` | 6 | 3 | 1 |
| `hub/tests/test_form_fields.py` | `apps/hub/tests/test_form_fields.py` | 14 | 0 | 0 |
| `hub/tests/test_form_plugins.py` | `apps/hub/tests/test_form_plugins.py` | 14 | 0 | 0 |
| `hub/tests/test_forms.py` | `apps/hub/tests/test_forms.py` | 21 | 0 | 0 |
| `hub/tests/test_hub.py` | `apps/hub/tests/test_hub.py` | 3 | 1 | 0 |
| `hub/tests/test_issues.py` | `apps/hub/tests/test_issues.py` | 5 | 0 | 0 |
| `hub/tests/test_media.py` | `plugins/media/tests/test_media.py` | 11 | 7 | 0 |
| `hub/tests/test_media_stream.py` | `plugins/media/tests/test_media_stream.py` | 9 | 1 | 0 |
| `hub/tests/test_notify.py` | `plugins/notify/tests/test_notify.py`, `plugins/notify/tests/test_webpush.py` | 13 | 3 | 0 |
| `hub/tests/test_oauth.py` | `packages/sdk/tests/test_oauth.py`, `apps/hub/tests/test_admin_ops.py`, `plugins/spotify/tests/test_spotify.py`, `apps/hub/tests/test_operations.py` | 11 | 5 | 0 |
| `hub/tests/test_operations.py` | `apps/hub/tests/test_operations.py`, `apps/hub/tests/test_catalog.py`, `apps/hub/tests/test_connections.py`, `apps/hub/tests/test_supervisor.py` | 40 | 27 | 3 |
| `hub/tests/test_outbox.py` | `apps/hub/tests/test_channels.py`, `apps/hub/tests/test_outbox.py` | 3 | 0 | 0 |
| `hub/tests/test_pages.py` | `apps/hub/tests/test_ws.py`, `apps/hub/tests/test_plugin_uis.py` | 6 | 6 | 1 |
| `hub/tests/test_pairing.py` | `apps/hub/tests/test_pairing_routes.py`, `apps/hub/tests/test_pairing.py` | 14 | 1 | 0 |
| `hub/tests/test_persister.py` | `apps/hub/tests/test_persister.py` | 11 | 3 | 1 |
| `hub/tests/test_plugin_uis.py` | `apps/hub/tests/test_plugin_uis.py`, `apps/hub/tests/test_ws.py` | 10 | 2 | 0 |
| `hub/tests/test_processes.py` | `apps/hub/tests/test_processes.py`, `apps/hub/tests/test_supervisor_processes.py` | 14 | 4 | 1 |
| `hub/tests/test_routes.py` | `apps/hub/tests/test_routes.py`, `apps/hub/tests/test_operations.py` | 15 | 10 | 6 |
| `hub/tests/test_screen.py` | `plugins/media/tests/test_screen.py` | 20 | 1 | 0 |
| `hub/tests/test_screen_watch.py` | `plugins/media/tests/test_screen_watch.py` | 6 | 4 | 0 |
| `hub/tests/test_screen_web.py` | `plugins/media/tests/test_screen_web.py` | 8 | 0 | 0 |
| `hub/tests/test_serve.py` | `apps/hub/tests/test_serve.py` | 1 | 0 | 0 |
| `hub/tests/test_service.py` | `apps/hub/tests/test_service.py` | 6 | 0 | 0 |
| `hub/tests/test_shell.py` | `apps/hub/tests/test_shell.py` | 9 | 0 | 0 |
| `hub/tests/test_smoke.py` | `apps/hub/tests/test_smoke.py` | 1 | 1 | 0 |
| `hub/tests/test_state.py` | `apps/hub/tests/test_registry.py`, `packages/sdk/tests/test_entities.py` | 13 | 8 | 0 |
| `hub/tests/test_streams.py` | `plugins/media/tests/test_go2rtc.py`, `packages/media/tests/test_stream_source.py`, `plugins/media/tests/test_live.py` | 16 | 4 | 1 |
| `hub/tests/test_suggest.py` | `apps/hub/tests/test_suggest.py` | 7 | 0 | 0 |
| `hub/tests/test_supervisor.py` | `apps/hub/tests/test_supervisor.py`, `apps/hub/tests/test_connections.py`, `packages/sdk/tests/test_entities.py` | 22 | 5 | 0 |
| `hub/tests/test_typegen.py` | `apps/hub/tests/test_typegen.py` | 11 | 7 | 0 |
| `hub/tests/test_video.py` | `plugins/media/tests/test_live.py`, `plugins/media/tests/test_media.py`, `plugins/media/tests/test_go2rtc.py` | 17 | 9 | 0 |
| `hub/tests/test_ws.py` | `apps/hub/tests/test_ws.py`, `apps/hub/tests/test_channels.py`, `apps/hub/tests/test_admin_socket.py` | 21 | 1 | 1 |
| `plugins/jellyfin/tests/test_jellyfin.py` | `plugins/jellyfin/tests/test_jellyfin.py`, `plugins/media/tests/test_media.py` | 53 | 2 | 0 |
| `plugins/jellyfin/ui/src/index.test.tsx` | `plugins/jellyfin/ui/src/index.test.tsx` | 12 | 0 | 0 |
| `plugins/k8s/tests/test_k8s.py` | `plugins/k8s/tests/test_k8s.py`, `apps/web/e2e/cluster.spec.ts`, `apps/hub/tests/test_ws.py` | 14 | 2 | 0 |
| `plugins/k8s/ui/src/index.test.tsx` | `plugins/k8s/ui/src/index.test.tsx`, `packages/ui/src/query.test.tsx` | 9 | 3 | 0 |
| `plugins/lgtv/tests/test_lgtv.py` | `plugins/lgtv/tests/test_lgtv.py` | 29 | 1 | 0 |
| `plugins/lgtv/ui/src/Remote.test.tsx` | `plugins/lgtv/ui/src/TvDetail.test.tsx` | 8 | 1 | 0 |
| `plugins/lgtv/ui/src/TvCard.test.tsx` | `plugins/lgtv/ui/src/TvCard.test.tsx` | 7 | 1 | 0 |
| `plugins/news/tests/test_news.py` | `plugins/news/tests/test_news.py`, `apps/web/e2e/news.spec.ts`, `apps/hub/tests/test_ws.py` | 19 | 1 | 0 |
| `plugins/news/tests/test_parse.py` | `plugins/news/tests/test_parse.py` | 14 | 0 | 0 |
| `plugins/news/ui/src/index.test.tsx` | `plugins/news/ui/src/index.test.tsx` | 20 | 0 | 0 |
| `plugins/pipewire/tests/test_commands.py` | `plugins/pipewire/tests/test_commands.py` | 5 | 0 | 0 |
| `plugins/pipewire/tests/test_pipewire.py` | `plugins/pipewire/tests/test_pipewire.py` | 29 | 0 | 0 |
| `plugins/pipewire/ui/src/BluetoothPage.test.tsx` | `plugins/pipewire/ui/src/BluetoothPage.test.tsx` | 3 | 0 | 0 |
| `plugins/pipewire/ui/src/Output.test.tsx` | `plugins/pipewire/ui/src/OutputCard.test.tsx` | 8 | 0 | 0 |
| `plugins/spotify/tests/test_players.py` | `plugins/spotify/tests/test_players.py` | 29 | 0 | 0 |
| `plugins/spotify/tests/test_spectrum.py` | `plugins/spotify/tests/test_spectrum.py` | 10 | 0 | 0 |
| `plugins/spotify/tests/test_spotify.py` | `plugins/spotify/tests/test_spotify.py`, `plugins/media/tests/test_media.py` | 50 | 1 | 0 |
| `plugins/spotify/tests/test_web_players.py` | `plugins/spotify/tests/test_web_players.py`, `plugins/spotify/ui/src/index.test.tsx` | 19 | 1 | 0 |
| `plugins/spotify/ui/src/index.test.tsx` | `plugins/spotify/ui/src/index.test.tsx` | 19 | 0 | 0 |
| `plugins/tapo/tests/test_tapo.py` | `plugins/tapo/tests/test_tapo.py` | 34 | 3 | 0 |
| `plugins/tapo/ui/src/Light.test.tsx` | `plugins/tapo/ui/src/index.test.tsx`, `apps/web/src/host/Slot.test.tsx` | 22 | 4 | 0 |
| `plugins/weather/tests/test_weather_alert.py` | `plugins/automation/tests/test_automation_weather.py` | 1 | 1 | 0 |
| `plugins/weather/tests/test_weather.py` | `plugins/weather/tests/test_weather.py` | 11 | 0 | 0 |
| `plugins/weather/ui/src/i18n.test.ts` | `plugins/weather/ui/src/i18n.test.ts` | 1 | 0 | 0 |
| `plugins/weather/ui/src/index.test.tsx` | `plugins/weather/ui/src/index.test.tsx` | 5 | 1 | 0 |
| `plugins/webcam/tests/test_webcam.py` | `plugins/webcam/tests/test_webcam.py`, `packages/ui/vite.test.ts` | 11 | 4 | 0 |
| `plugins/webcam/ui/src/WebcamUi.test.tsx` | `plugins/webcam/ui/src/CameraDetail.test.tsx` | 6 | 2 | 0 |
| `web/e2e/automations.spec.ts` | `apps/web/e2e/automations.spec.ts` | 4 | 0 | 0 |
| `web/e2e/cards.spec.ts` | `apps/web/e2e/cards.spec.ts` | 7 | 0 | 0 |
| `web/e2e/chat.spec.ts` | `apps/web/e2e/chat.spec.ts` | 2 | 0 | 0 |
| `web/e2e/cluster.spec.ts` | `apps/web/e2e/cluster.spec.ts` | 2 | 0 | 0 |
| `web/e2e/dashboard.spec.ts` | `apps/web/e2e/dashboard.spec.ts` | 5 | 0 | 0 |
| `web/e2e/jellyfin.spec.ts` | `apps/web/e2e/jellyfin.spec.ts` | 7 | 0 | 0 |
| `web/e2e/media.spec.ts` | `apps/web/e2e/media.spec.ts` | 6 | 0 | 0 |
| `web/e2e/news.spec.ts` | `apps/web/e2e/news.spec.ts` | 4 | 0 | 0 |
| `web/e2e/player.spec.ts` | `apps/web/e2e/player.spec.ts`, `apps/web/e2e/shell.spec.ts` | 4 | 0 | 0 |
| `web/e2e/settings.spec.ts` | `apps/web/e2e/settings.spec.ts` | 16 | 0 | 0 |
| `web/e2e/shell.spec.ts` | `apps/web/e2e/shell.spec.ts`, `apps/web/e2e/settings.spec.ts` | 5 | 1 | 0 |
| `web/e2e/spotify.spec.ts` | `apps/web/e2e/spotify.spec.ts` | 10 | 0 | 0 |
| `webos/app/src/App.test.tsx` | `apps/tv/app/src/App.test.tsx` | 12 | 0 | 0 |
| `webos/app/src/connection.test.ts` | `apps/tv/app/src/connection.test.ts` | 9 | 0 | 0 |
| `webos/app/src/Idle.test.tsx` | `apps/tv/app/src/Idle.test.tsx` | 5 | 0 | 0 |
| `webos/app/src/LivePlayer.test.tsx` | `apps/tv/app/src/LivePlayer.test.tsx` | 6 | 2 | 0 |
| `webos/app/src/live.test.ts` | `apps/tv/app/src/live.test.ts`, `apps/tv/app/src/LivePlayer.test.tsx` | 9 | 6 | 0 |
| `webos/app/src/PairingScreen.test.tsx` | `apps/tv/app/src/PairingScreen.test.tsx` | 7 | 0 | 0 |
| `webos/app/src/screen.test.ts` | `apps/tv/app/src/screen.test.ts` | 14 | 0 | 0 |
| `webos/app/src/update.test.tsx` | `apps/tv/app/src/update.test.tsx` | 3 | 0 | 0 |
| `webos/launcher/launcher.test.js` | `apps/tv/launcher/launcher.test.js` | 2 | 0 | 0 |
| `web/scripts/check-styling.test.ts` | `apps/web/scripts/check-styling.test.ts` | 19 | 0 | 0 |
| `web/scripts/entry.test.ts` | `scripts/entry.test.ts` | 1 | 1 | 0 |
| `web/scripts/no-tv.test.ts` | `scripts/no-tv.test.ts` | 2 | 0 | 0 |
| `web/scripts/pwa.test.ts` | `apps/web/scripts/pwa.test.ts` | 5 | 0 | 0 |
| `web/scripts/theme.test.ts` | `scripts/theme.test.ts` | 5 | 0 | 0 |
| `web/scripts/typegen.test.ts` | `apps/web/scripts/typegen.test.ts` | 3 | 0 | 0 |
| `web/sdk/src/components/shelter/data.test.tsx` | `packages/ui/src/components/shelter/data.test.tsx` | 7 | 0 | 0 |
| `web/sdk/src/components/shelter/lists.test.tsx` | `packages/media/src/components/lists.test.tsx` | 7 | 0 | 0 |
| `web/sdk/src/components/shelter/List.test.tsx` | `packages/ui/src/components/shelter/List.test.tsx` | 1 | 0 | 0 |
| `web/sdk/src/components/shelter/media-pages.test.tsx` | `packages/media/src/components/media-pages.test.tsx` | 9 | 2 | 2 |
| `web/sdk/src/components/shelter/media.test.tsx` | `packages/media/src/components/media.test.tsx` | 20 | 2 | 0 |
| `web/sdk/src/components/shelter/parts.test.tsx` | `packages/ui/src/components/shelter/parts.test.tsx`, `packages/media/src/components/PlayerCard.test.tsx` | 26 | 2 | 0 |
| `web/sdk/src/components/shelter/Photo.test.tsx` | `packages/ui/src/components/shelter/Photo.test.tsx` | 1 | 0 | 0 |
| `web/sdk/src/components/shelter/places.test.tsx` | `packages/media/src/components/MediaToolbar.test.tsx`, `packages/ui/src/components/shelter/places.test.tsx` | 7 | 0 | 0 |
| `web/sdk/src/components/shelter/PlayerPicker.test.tsx` | `packages/media/src/components/PlayerPicker.test.tsx` | 2 | 0 | 0 |
| `web/sdk/src/components/shelter/remote.test.tsx` | `packages/ui/src/components/shelter/repeat.test.tsx`, `packages/media/src/components/remote.test.tsx` | 10 | 0 | 0 |
| `web/sdk/src/components/shelter/search.test.tsx` | `packages/media/src/components/search.test.tsx` | 7 | 0 | 0 |
| `web/sdk/src/components/shelter/shelter.test.tsx` | `packages/ui/src/components/shelter/shelter.test.tsx` | 9 | 0 | 0 |
| `web/sdk/src/components/shelter/Spectrum.test.tsx` | `packages/media/src/components/Spectrum.test.tsx` | 7 | 0 | 0 |
| `web/sdk/src/components/shelter/StreamPlayer.test.tsx` | `packages/media/src/components/StreamPlayer.test.tsx` | 12 | 2 | 0 |
| `web/sdk/src/components/shelter/VideoView.test.tsx` | `packages/media/src/components/VideoView.test.tsx` | 12 | 1 | 0 |
| `web/sdk/src/forms/compound.test.tsx` | `packages/ui/src/forms/compound.test.tsx` | 27 | 0 | 0 |
| `web/sdk/src/forms/issues.test.tsx` | `packages/ui/src/forms/issues.test.tsx` | 14 | 0 | 0 |
| `web/sdk/src/forms/items.test.tsx` | `packages/ui/src/forms/items.test.tsx` | 26 | 0 | 0 |
| `web/sdk/src/forms/kinds.test.tsx` | `packages/ui/src/forms/kinds.test.tsx` | 19 | 0 | 0 |
| `web/sdk/src/forms/SchemaForm.test.tsx` | `packages/ui/src/forms/SchemaForm.test.tsx` | 21 | 0 | 0 |
| `web/sdk/src/forms/screens.test.tsx` | `packages/ui/src/forms/screens.test.tsx` | 14 | 0 | 0 |
| `web/sdk/src/forms/sofar.test.tsx` | `packages/ui/src/forms/sofar.test.tsx` | 10 | 0 | 0 |
| `web/sdk/src/forms/suggest.test.tsx` | `packages/ui/src/forms/suggest.test.tsx` | 8 | 0 | 0 |
| `web/sdk/src/media/cache.test.tsx` | `packages/media/src/cache.test.tsx` | 2 | 0 | 0 |
| `web/sdk/src/source.test.tsx` | `packages/ui/src/query.test.tsx`, `packages/ui/src/components/shelter/data.test.tsx` | 8 | 4 | 0 |
| `web/sdk/src/tone.test.ts` | `packages/ui/src/tone.test.ts`, `packages/media/src/tone.test.ts` | 5 | 0 | 0 |
| `web/sdk/src/ui/markdown.test.ts` | `packages/ui/src/ui/markdown.test.ts` | 7 | 0 | 0 |
| `web/sdk/vite.test.ts` | `packages/ui/vite.test.ts` | 2 | 0 | 0 |
| `web/src/chat/Chat.test.tsx` | `apps/web/src/chat/Chat.test.tsx`, `packages/ui/src/steps.test.ts` | 10 | 1 | 0 |
| `web/src/core/agent.test.ts` | `apps/web/src/core/agent.test.ts` | 9 | 0 | 0 |
| `web/src/core/connection.test.ts` | `apps/web/src/core/connection.test.ts` | 12 | 0 | 0 |
| `web/src/core/i18n/i18n.test.ts` | `apps/web/src/core/i18n/i18n.test.ts` | 3 | 0 | 0 |
| `web/src/core/overlay.test.ts` | `apps/web/src/core/overlay.test.ts` | 5 | 0 | 0 |
| `web/src/core/push.test.ts` | `apps/web/src/core/push.test.ts` | 3 | 1 | 0 |
| `web/src/core/router.test.ts` | `apps/web/src/core/router.test.ts` | 4 | 0 | 0 |
| `web/src/core/store.test.ts` | `apps/web/src/core/store.test.ts` | 14 | 4 | 0 |
| `web/src/core/themeColor.test.ts` | `apps/web/src/core/themeColor.test.ts` | 3 | 0 | 0 |
| `web/src/core/topics.test.ts` | `apps/web/src/core/topics.test.ts` | 6 | 0 | 0 |
| `web/src/core/view.test.ts` | `apps/web/src/core/view.test.ts` | 3 | 1 | 1 |
| `web/src/dashboard/dashboard.test.ts` | `apps/web/src/dashboard/dashboard.test.ts` | 9 | 1 | 0 |
| `web/src/dashboard/drop.test.ts` | `apps/web/src/dashboard/drop.test.ts` | 5 | 0 | 0 |
| `web/src/dashboard/keys.test.ts` | `apps/web/src/dashboard/keys.test.ts` | 4 | 0 | 0 |
| `web/src/host/CardFrame.test.tsx` | `apps/web/src/host/CardFrame.test.tsx` | 3 | 1 | 0 |
| `web/src/host/PageIcon.test.tsx` | `apps/web/src/host/PageIcon.test.tsx` | 4 | 0 | 0 |
| `web/src/host/PairingScreen.test.tsx` | `apps/web/src/host/PairingScreen.test.tsx` | 3 | 0 | 0 |
| `web/src/host/Slot.test.tsx` | `apps/web/src/host/Slot.test.tsx` | 6 | 1 | 0 |
| `web/src/host/toneInk.test.ts` | `apps/web/src/host/toneInk.test.ts` | 1 | 0 | 0 |
| `web/src/mobile/Approve.test.tsx` | `apps/web/src/mobile/Approve.test.tsx` | 3 | 0 | 0 |
| `web/src/mobile/App.test.tsx` | `apps/web/src/mobile/App.test.tsx` | 1 | 0 | 0 |
| `web/src/mobile/Frame.test.tsx` | `apps/web/src/mobile/Frame.test.tsx` | 3 | 0 | 0 |
| `web/src/mobile/places.test.tsx` | `apps/web/src/mobile/places.test.tsx` | 7 | 0 | 0 |
| `web/src/mobile/settings/Connections.test.tsx` | `apps/web/src/mobile/settings/Connections.test.tsx` | 18 | 5 | 0 |
| `web/src/mobile/settings/Settings.test.tsx` | `apps/web/src/mobile/settings/Settings.test.tsx` | 7 | 0 | 0 |
| `web/src/mobile/Shell.test.tsx` | `apps/web/src/mobile/Shell.test.tsx` | 11 | 5 | 0 |
| `web/src/player/Player.test.tsx` | `apps/web/src/player/Player.test.tsx` | 12 | 0 | 0 |
| `web/src/player/screen.test.ts` | `apps/web/src/player/screen.test.ts` | 11 | 0 | 0 |

## 4. Rows that wait for a later slice

None. `shelter import-v2` (slice 39a) had no v2 test to match: it was new in v3. Its tests
(`kernel/tests/test_import_v2.py`, `test_import_steps.py`, at commit `08318ea`; removed with
the command after the cutover) covered what v2 kept: every table
of v2's migrations 0002 to 0004 (`automations`, `automation_runs`, `agent_sessions`,
`agent_runs`, `agent_facts`, `push_subscriptions`), every v2 section (`[llm]`, `[agent]`,
`[automation]`, `[streams]`, `[screen]`, `[notify]`), and each row of the step table in
slice 39's entry of `docs/plan.md`.

## 5. Cases matched by hand

### `core/tests/test_audio.py`

| v2 case | v3 |
|---|---|
| test_type_is_the_contract_type_audio_output | `packages/media/tests/test_audio.py`: test_types |

### `core/tests/test_automation.py`

| v2 case | v3 |
|---|---|
| test_automation_is_a_contract_type_with_a_bare_id | §11 contract types in core |
| test_one_without_triggers_is_a_scene | `plugins/automation/tests/test_automation.py`: test_a_scene_is_saved_and_run |

### `core/tests/test_entities.py`

| v2 case | v3 |
|---|---|
| test_plugin_type_is_namespaced | `packages/sdk/tests/test_entities.py`: test_type_id_is_the_package_and_the_class_name_in_snake_case |
| test_name_is_snake_case_of_the_class | `packages/sdk/tests/test_entities.py`: test_type_id_is_the_package_and_the_class_name_in_snake_case |
| test_contract_type_is_bare | §11 contract types in core |
| test_explicit_name | `packages/sdk/tests/test_entities.py`: test_an_explicit_type_name |
| test_subclass_names_itself | `packages/sdk/tests/test_entities.py`: test_types_list_the_class_and_every_entity_class_above_it_most_specific_first |
| test_field_named_like_a_class_setting_is_refused | §11 EntityType (no class settings; `package=` and `type_name=` are class keywords) |
| test_bad_name_is_refused | `packages/sdk/tests/test_entities.py`: test_a_bad_type_name_is_refused |
| test_entity_type_id_uses_its_plugin | `packages/sdk/tests/test_entities.py`: test_the_package_comes_from_the_module |
| test_declared_on_the_type | §11 EntityType (capabilities; V5) |
| test_inherited_unless_given | §11 EntityType (capabilities; V5) |
| test_none_by_default | §11 EntityType (capabilities; V5) |
| test_entity_supports_its_own | §11 EntityType (capabilities; V5) |
| test_unknown_capability_is_refused | §11 EntityType (capabilities; V5) |
| test_options_become_tuples | §11 EntityType (options; V5) |
| test_option_values_must_not_be_a_str | `packages/sdk/tests/test_operations.py`: test_it_must_name_a_list_field_of_the_state |
| test_ranges_are_integer_bounds | `packages/sdk/tests/test_values.py`: test_a_range_is_two_bounds_low_first |
| test_a_range_must_be_ordered_integers | `packages/sdk/tests/test_values.py`: test_a_range_with_its_bounds_swapped_is_refused |
| test_is_hashable | §11 EntityType (the `Entity` record) |
| test_owner_only_by_default | `packages/sdk/tests/test_entities.py`: test_name_and_guests |
| test_value_is_validated | `packages/sdk/tests/test_entities.py`: test_a_state_is_frozen_and_refuses_unknown_fields |
| test_value_is_immutable | `packages/sdk/tests/test_entities.py`: test_a_state_is_frozen_and_refuses_unknown_fields |
| test_capture_returns_a_step | `packages/sdk/tests/test_entities.py`: test_capture_gives_the_call_that_brings_the_state_back |
| test_ref_reads_its_entity | §11 Contract (`Ref`) |
| test_ref_keeps_its_type_argument | §11 Contract (`Ref`) |
| test_option_is_annotation_metadata | `packages/sdk/tests/test_entities.py`: test_one_of_names_a_state_field |
| test_range_is_annotation_metadata | `packages/sdk/tests/test_entities.py`: test_within_names_a_state_field |

### `core/tests/test_errors.py`

| v2 case | v3 |
|---|---|
| test_every_error_has_a_stable_code | `packages/sdk/tests/test_errors.py`: test_every_error_has_a_stable_code_and_http_status |

### `core/tests/test_media.py`

| v2 case | v3 |
|---|---|
| test_defaults_refuse | `packages/media/tests/test_media.py`: test_defaults_refuse_or_do_nothing |
| test_a_source_without_them_refuses | `packages/media/tests/test_media.py`: test_a_library_without_them_refuses |
| test_a_source_with_them_answers | `packages/media/tests/test_media.py`: test_a_library_with_them_answers |
| test_a_file_by_default | `plugins/media/tests/test_screen.py`: test_a_file_s_urls_are_the_media_connection_s_stream_routes |
| test_a_live_picture_names_its_video | `plugins/media/tests/test_screen.py`: test_a_live_picture_names_its_source |
| test_a_live_picture_keeps_its_title_while_it_shows | `packages/media/tests/test_media.py`: test_a_stream_source_keeps_its_title_while_it_shows |
| test_types_are_contract_types | `packages/media/tests/test_media.py`: test_types |
| test_a_player_may_show_its_sound | `packages/media/tests/test_media.py`: test_what_a_player_can_do_is_its_state |

### `core/tests/test_oauth.py`

| v2 case | v3 |
|---|---|
| test_an_implementation_loads_with_no_operations | §11 OAuth (the `OAuth` base) |
| test_a_missing_method_is_refused | §11 OAuth (the `OAuth` base) |

### `core/tests/test_operations.py`

| v2 case | v3 |
|---|---|
| test_entity_type_comes_from_ref | `packages/sdk/tests/test_operations.py`: test_the_target_is_the_entity_class |
| test_entity_is_sent_as_its_id | `packages/sdk/tests/test_operations.py`: test_an_entity_class_parameter_is_sent_as_its_id |
| test_schema_lists_the_given_entities | `apps/hub/tests/test_catalog.py`: test_the_schema_lists_the_entities_it_may_target_now |
| test_a_later_ref_names_another_entity | `packages/sdk/tests/test_operations.py`: test_its_schema_names_the_entity_type |
| test_a_later_ref_has_no_enum | `packages/sdk/tests/test_operations.py`: test_its_schema_names_the_entity_type |
| test_optional_ref_is_refused | `packages/sdk/tests/test_operations.py`: test_an_optional_entity_is_refused |
| test_ref_in_a_list_is_refused | `packages/sdk/tests/test_operations.py`: test_entities_in_a_list_are_refused |
| test_operation_without_entity | `packages/sdk/tests/test_operations.py`: test_an_operation_without_one |
| test_schema_asks_for_the_connection_while_more_than_one_runs | §11 connection argument |
| test_schema_takes_no_connection_with_an_entity | §11 connection argument |
| test_connection_is_reserved_without_an_entity | §11 connection argument |
| test_connection_is_a_parameter_with_an_entity | §11 connection argument |
| test_option_key_is_read | `packages/sdk/tests/test_operations.py`: test_the_state_field_is_read |
| test_schema_enum_joins_the_entities_options | `packages/sdk/tests/test_operations.py`: test_the_schema_joins_the_values_the_states_offer |
| test_schema_does_not_change_the_model_schema | `packages/sdk/tests/test_operations.py`: test_the_schema_does_not_change_the_model_schema |
| test_option_needs_an_entity | `packages/sdk/tests/test_operations.py`: test_it_needs_an_entity_target |
| test_option_on_a_non_str_is_refused | `packages/sdk/tests/test_operations.py`: test_a_non_str_is_refused |
| test_option_in_a_list_is_refused | `packages/sdk/tests/test_operations.py`: test_one_in_a_list_is_refused |
| test_self_is_skipped | `packages/sdk/tests/test_operations.py`: test_self_is_skipped_and_the_method_named |
| test_range_key_is_read | `packages/sdk/tests/test_operations.py`: test_the_state_field_is_read |
| test_schema_bounds_join_the_entities_ranges | `packages/sdk/tests/test_operations.py`: test_the_schema_joins_the_bounds_of_the_states |
| test_schema_without_ranges_has_no_bounds | `packages/sdk/tests/test_operations.py`: test_states_without_a_range_add_no_bounds |
| test_range_needs_an_entity | `packages/sdk/tests/test_operations.py`: test_it_needs_an_entity_target |
| test_range_on_a_non_int_is_refused | `packages/sdk/tests/test_operations.py`: test_a_non_int_is_refused |
| test_range_in_a_list_is_refused | `packages/sdk/tests/test_operations.py`: test_one_in_a_list_is_refused |

### `core/tests/test_plugin.py`

| v2 case | v3 |
|---|---|
| test_ids_are_per_plugin_and_contract | `packages/sdk/tests/test_plugin.py`: test_ids_are_the_plugin_and_the_method |
| test_contract_operation_takes_the_contract_metadata | `packages/sdk/tests/test_plugin.py`: test_an_implementation_takes_the_interface_id_and_metadata |
| test_hub_only_methods_are_not_operations | `packages/sdk/tests/test_plugin.py`: test_an_undecorated_method_has_no_spec |
| test_unimplemented_contract_operation_is_refused | `packages/sdk/tests/test_plugin.py`: test_a_type_that_leaves_out_an_abstract_operation_is_refused |
| test_contract_operation_with_a_default_may_be_left_out | `packages/sdk/tests/test_plugin.py`: test_an_optional_operation_left_out_runs_its_body |
| test_default_on_a_hub_only_method_is_refused | §11 Contract (`@default`) |
| test_redeclared_contract_operation_is_refused | `packages/sdk/tests/test_plugin.py`: test_an_operation_declared_again_is_refused |
| test_contracts_sharing_a_method_are_refused | `packages/sdk/tests/test_plugin.py`: test_two_interfaces_that_declare_one_method_are_refused |
| test_connection_member_is_not_an_operation | `packages/sdk/tests/test_connection.py`: test_a_decorated_member_of_connection_is_no_operation |
| test_override_of_an_own_operation_keeps_its_decorator | §11 unused (redeclaring an operation in a subclass) |
| test_own_operation_overridden_with_its_decorator | §11 unused (redeclaring an operation in a subclass) |
| test_own_entity_type_must_be_listed | `apps/hub/tests/test_supervisor.py`: test_an_entity_of_a_type_its_plugin_does_not_list_is_refused |
| test_plugin_id_must_not_be_a_contract_namespace | §11 Contract (contract namespaces) |
| test_namespace_is_checked | §11 Contract (contract namespaces) |
| test_contract_needs_namespace_and_entity_type | §11 Contract |
| test_contract_type_must_be_a_contract_type | §11 Contract |
| test_contract_operation_must_target_its_type | §11 Contract |
| test_members_come_from_the_scope | `packages/sdk/tests/test_connection.py`: test_members_come_from_the_host |
| test_background_work_and_settings_go_to_the_scope | `packages/sdk/tests/test_connection.py`: test_background_work_and_settings_go_to_the_host |
| test_entities_come_from_the_scope | `packages/sdk/tests/test_connection.py`: test_its_entities_are_added_through_the_host |

### `core/tests/test_smoke.py`

| v2 case | v3 |
|---|---|
| test_imports | `packages/sdk/tests/test_smoke.py`: test_the_package_is_typed |

### `core/tests/test_tv.py`

| v2 case | v3 |
|---|---|
| test_type_is_the_contract_type_tv | `packages/media/tests/test_tv.py`: test_types |

### `core/tests/test_video.py`

| v2 case | v3 |
|---|---|
| test_video_is_a_contract_type_with_a_bare_id | §11 hub media (the `video` type) |
| test_a_program_and_frames_need_something_to_run | §11 unused (`Source.program`, `Source.frames`) |

### `hub/src/shelter/automation/ui/src/editor.test.tsx`

| v2 case | v3 |
|---|---|
| an owner makes a scene: a name, a step from an operation's form and a wait, saved with consent | `plugins/automation/ui/src/editor.test.tsx`: an owner makes a scene: a name, a step on a target from an operation's form and a wait, saved with consent |
| an operation with no entity to target yet cannot make a step | `plugins/automation/ui/src/editor.test.tsx`: an operation with nothing to act on yet cannot make a step |
| an owner edits a scene's steps from its view; a stopped entity and a missing operation stay | `plugins/automation/ui/src/editor.test.tsx`: an owner edits a scene's steps from its view; a stopped target and a missing operation stay |
| an argument the form lacks now stays: the connection while the other one is stopped | `plugins/automation/ui/src/editor.test.tsx`: an entity choice names its options, and a stored one they lack stays first and checked |

### `hub/src/shelter/screen/ui/src/index.test.tsx`

| v2 case | v3 |
|---|---|
| a screen player's card shows what plays and pauses it | `packages/media/src/screen.test.tsx`: a screen's card shows what plays and pauses it |
| pages, the detail and other entities are not drawn | `packages/media/src/screen.test.tsx`: a screen's detail is the player's full controls |

### `hub/tests/test_admin_ops.py`

| v2 case | v3 |
|---|---|
| test_a_refused_change_answers_with_its_error_code | `apps/hub/tests/test_admin_ops.py`: test_a_refused_change_says_what_is_wrong |
| test_a_guest_may_not_call_an_admin_operation | `apps/hub/tests/test_admin_ops.py`: test_a_guest_may_not_call_a_hub_operation |
| test_a_guest_override_reaches_a_guest_s_view_and_lasts | `apps/hub/tests/test_admin_ops.py`: test_a_guest_override_reaches_a_guest_and_lasts |

### `hub/tests/test_advanced.py`

| v2 case | v3 |
|---|---|
| test_a_connection_reads_and_follows_other_connections_entities | `apps/hub/tests/test_door.py`: test_a_connection_follows_other_connections_entities |
| test_a_connection_runs_operations_as_the_hub | `apps/hub/tests/test_door.py`: test_a_connection_calls_by_name_as_the_hub |
| test_a_connection_streams_an_item_and_reports_progress_to_its_source | `plugins/media/tests/test_screen.py`: test_reports_become_state_and_progress |
| test_a_stopped_connection_s_channel_and_listeners_are_gone | `apps/hub/tests/test_connection_channels.py`: test_a_stopped_connection_s_channel_is_gone_and_free_to_register_again |
| test_the_catalog_checks_a_call_without_running_it | `apps/hub/tests/test_catalog.py`: test_a_call_that_would_run_passes_and_does_not_run |
| test_the_catalog_lists_the_plugins_operations_without_the_kernels | `apps/hub/tests/test_catalog.py`: test_the_hub_s_operations_are_not_in_the_catalog |
| test_the_catalog_schema_offers_the_entities_and_connections_that_serve_it | `apps/hub/tests/test_catalog.py`: test_a_connection_operation_targets_the_running_connections_of_its_plugin |
| test_the_catalog_accepts_an_entity_of_a_stopped_connection | `apps/hub/tests/test_catalog.py`: test_a_call_on_a_stopped_connection_passes_once_its_arguments_parse |
| test_the_catalog_refuses_a_connection_whose_plugin_lacks_the_operation | `apps/hub/tests/test_catalog.py`: test_a_connection_of_another_plugin_is_refused |

### `hub/tests/test_agent.py`

| v2 case | v3 |
|---|---|
| test_a_guest_asking_while_the_agent_is_off_is_told_it_is_off | `plugins/agent/tests/test_channel.py`: test_a_guest_asking_while_the_agent_is_off_gets_no_channel |

### `hub/tests/test_automation.py`

| v2 case | v3 |
|---|---|
| test_the_plugin_ships_with_the_hub | `plugins/automation/tests/test_automation.py`: test_the_plugin_is_installed |

### `hub/tests/test_automation_editor.py`

| v2 case | v3 |
|---|---|
| test_a_step_s_form_offers_the_connections_while_more_than_one_serves_it | `plugins/automation/tests/test_automation_editor.py`: test_a_step_targets_the_connections_that_serve_it |
| test_guests_read_neither | `plugins/automation/tests/test_automation_editor.py`: test_guests_read_none_of_them |

### `hub/tests/test_automation_page.py`

| v2 case | v3 |
|---|---|
| test_owners_get_the_page_with_the_automations_that_have_triggers | `plugins/automation/ui/src/index.test.tsx`: the manifest's page is for owners only and is the page the UI draws |
| test_a_scene_that_gets_a_trigger_moves_to_the_page | `plugins/automation/ui/src/index.test.tsx`: the page holds its connection's automations; a scene that gets a trigger moves to the automations |

### `hub/tests/test_automation_thresholds.py`

| v2 case | v3 |
|---|---|
| test_saving_refuses_a_line_with_a_change_and_a_path_the_value_lacks | `plugins/automation/tests/test_automation_thresholds.py`: test_saving_refuses_a_path_the_value_lacks; `plugins/automation/tests/test_automation_thresholds.py`: test_saving_refuses_a_line_with_a_change_and_a_malformed_path |

### `hub/tests/test_automation_triggers.py`

| v2 case | v3 |
|---|---|
| test_saving_refuses_a_state_trigger_on_what_does_not_exist | `plugins/automation/tests/test_automation_triggers.py`: test_saving_refuses_a_trigger_on_what_does_not_exist |

### `hub/tests/test_config.py`

| v2 case | v3 |
|---|---|
| test_reads_sections_and_keeps_the_api_key_secret | `plugins/agent/tests/test_settings.py`: test_the_api_key_stays_secret |
| test_refuses_a_file_others_can_read | `apps/hub/tests/test_config.py`: test_a_file_others_can_read_is_read (§5.7: `config.toml` holds no secret, V10, so its mode is the person's choice) |

### `hub/tests/test_connections.py`

| v2 case | v3 |
|---|---|
| test_load_starts_enabled_rows_and_single_plugins | `apps/hub/tests/test_connections.py`: test_the_load_starts_enabled_rows_and_leaves_disabled_ones |
| test_a_single_plugin_with_invalid_config_is_in_error | `apps/hub/tests/test_supervisor.py`: test_invalid_stored_settings_are_an_error_without_a_retry |
| test_add_refuses_a_plugin_it_cannot_add | `apps/hub/tests/test_connections.py`: test_add_refuses_a_plugin_that_is_not_installed |
| test_disable_stops_a_connection_and_enable_starts_it | `apps/hub/tests/test_connections.py`: test_disable_hides_a_connection_s_entities_and_enable_brings_them_back |
| test_a_single_plugin_is_not_editable | §11 `single` (V14: every connection is edited the same way) |
| test_a_single_plugin_cannot_save_its_settings | §11 `single` (V14: every connection is edited the same way) |
| test_rows_that_clash_with_a_single_plugin_are_ignored | §11 `single` (V14: no reserved connection ids) |
| test_a_single_plugin_keeps_its_entities_visibility | §11 `single` (V14: every connection keeps its guest overrides the same way); `apps/hub/tests/test_connections.py`: test_a_guest_override_is_stored_and_outlives_a_restart |
| test_a_guest_override_is_stored_with_the_row | `apps/hub/tests/test_connections.py`: test_a_guest_override_is_stored_and_outlives_a_restart |
| test_an_override_of_an_entity_no_longer_shown_can_be_cleared | `apps/hub/tests/test_connections.py`: test_an_override_of_an_entity_no_longer_known_can_be_cleared |

### `hub/tests/test_database.py`

| v2 case | v3 |
|---|---|
| test_save_inserts_and_replaces | `apps/hub/tests/test_database.py`: test_last_states_keep_their_entity_and_save_inserts_and_replaces |
| test_a_connection_store_keeps_values_by_connection | `apps/hub/tests/test_store.py`: test_a_key_keeps_its_value_by_connection |
| test_a_connection_row_changes_its_settings_and_enabled | `apps/hub/tests/test_database.py`: test_a_connection_row_changes_its_settings_enabled_and_guests |
| test_removing_a_connection_deletes_its_storage_and_last_states | `apps/hub/tests/test_database.py`: test_removing_a_connection_deletes_its_store_and_last_states |

### `hub/tests/test_discovery.py`

| v2 case | v3 |
|---|---|
| test_a_plugin_whose_own_operation_is_a_contract_operation_is_skipped | §11 connection argument (per-plugin operation ids) |
| test_a_plugin_with_a_kernel_namespace_as_its_id_is_skipped | `apps/hub/tests/test_discovery.py`: test_a_plugin_with_a_hub_namespace_as_its_id_is_skipped |
| test_entity_types_map_type_ids_to_classes | `apps/hub/tests/test_catalog.py`: test_every_entity_type_is_listed_with_the_schema_of_each_of_its_events |

### `hub/tests/test_hub.py`

| v2 case | v3 |
|---|---|
| test_a_single_plugin_runs_and_its_state_outlives_a_restart | `apps/hub/tests/test_hub.py`: test_a_connection_runs_and_its_state_outlives_a_restart |

### `hub/tests/test_media.py`

| v2 case | v3 |
|---|---|
| test_a_source_s_artwork_is_served_as_an_image | `plugins/media/tests/test_media.py`: test_a_library_s_artwork_is_served_as_an_image |
| test_artwork_is_fetched_from_the_source_once | `plugins/media/tests/test_media.py`: test_artwork_is_fetched_from_the_library_once |
| test_the_source_s_errors_reach_the_client | `plugins/media/tests/test_media.py`: test_the_library_s_errors_reach_the_client |
| test_a_guest_gets_only_the_artwork_of_sources_it_may_see | `plugins/media/tests/test_media.py`: test_a_guest_gets_only_the_artwork_of_libraries_it_may_see |
| test_only_a_media_source_has_artwork | `plugins/media/tests/test_media.py`: test_only_a_library_has_artwork |
| test_a_stopped_source_has_no_artwork | `plugins/media/tests/test_media.py`: test_a_stopped_library_has_no_artwork |
| test_a_guest_reads_a_source_s_detail_and_home | `plugins/media/tests/test_media.py`: test_a_guest_reads_a_library_s_detail_and_home |

### `hub/tests/test_media_stream.py`

| v2 case | v3 |
|---|---|
| test_only_a_media_source_has_streams | `plugins/media/tests/test_media_stream.py`: test_only_a_stream_source_has_streams |

### `hub/tests/test_notify.py`

| v2 case | v3 |
|---|---|
| test_the_plugin_ships_with_the_hub | `plugins/notify/tests/test_notify.py`: test_the_plugin_is_installed |
| test_an_unpaired_clients_subscriptions_are_forgotten | `plugins/notify/tests/test_notify.py`: test_an_unpaired_clients_subscriptions_are_forgotten_at_start |
| test_an_automation_step_pushes | `plugins/notify/tests/test_notify.py`: test_a_step_by_name_pushes |

### `hub/tests/test_oauth.py`

| v2 case | v3 |
|---|---|
| test_a_state_names_its_plugin | `packages/sdk/tests/test_oauth.py`: test_another_connection_s_state_is_refused |
| test_a_connection_without_an_account_cannot_start | `apps/hub/tests/test_operations.py`: test_an_unknown_operation_is_not_found |
| test_a_stopped_connection_cannot_start | `apps/hub/tests/test_admin_ops.py`: test_a_stopped_connection_s_setup_action_is_unavailable |
| test_guests_cannot_start_a_login | `apps/hub/tests/test_admin_ops.py`: test_an_owner_runs_a_setup_action_and_a_guest_may_not |
| test_plugins_say_which_log_in_to_an_account | `apps/hub/tests/test_admin_ops.py`: test_an_owner_s_view_names_a_connection_s_setup_actions |

### `hub/tests/test_operations.py`

| v2 case | v3 |
|---|---|
| test_a_call_runs_on_the_connection_that_owns_the_entity | `apps/hub/tests/test_operations.py`: test_a_call_runs_on_the_entity_it_targets |
| test_a_contract_call_runs_on_the_plugin_that_owns_the_entity | `apps/hub/tests/test_operations.py`: test_an_interface_operation_runs_on_the_entity_of_either_plugin |
| test_options_reach_the_method | `apps/hub/tests/test_operations.py`: test_a_value_the_entity_offers_reaches_the_method |
| test_validate_parses_and_resolves | `apps/hub/tests/test_catalog.py`: test_a_call_that_would_run_passes_and_does_not_run |
| test_a_guest_needs_a_guest_entity | `apps/hub/tests/test_operations.py`: test_a_guest_needs_a_target_visible_to_guests |
| test_a_later_ref_reaches_the_method_from_any_connection | `apps/hub/tests/test_operations.py`: test_an_entity_argument_arrives_as_a_proxy_of_its_type |
| test_a_guest_needs_every_entity_it_names_to_be_a_guest_entity | `apps/hub/tests/test_operations.py`: test_a_guest_needs_every_entity_it_names_to_be_visible_to_guests |
| test_a_later_ref_must_name_an_entity_of_its_type | `apps/hub/tests/test_operations.py`: test_an_entity_argument_must_name_an_entity_of_its_type |
| test_a_later_ref_of_a_down_connection | `apps/hub/tests/test_operations.py`: test_an_entity_argument_of_a_down_connection_is_unavailable |
| test_a_value_outside_the_entity_s_range_is_refused | `apps/hub/tests/test_operations.py`: test_a_value_outside_the_entity_s_range_gives_an_issue_at_its_parameter |
| test_a_saved_call_on_a_down_connection_passes_its_range | `apps/hub/tests/test_catalog.py`: test_a_call_on_a_stopped_connection_passes_once_its_arguments_parse |
| test_an_entity_of_a_plugin_without_the_contract_is_refused | `apps/hub/tests/test_operations.py`: test_an_entity_of_another_type_is_refused |
| test_an_entity_of_a_known_connection_is_unavailable_while_it_is_down | `apps/hub/tests/test_operations.py`: test_an_entity_of_a_stopped_connection_is_unavailable |
| test_an_entity_of_no_connection_is_invalid | `apps/hub/tests/test_operations.py`: test_an_unknown_entity_is_not_found |
| test_an_entity_of_a_removed_connection_is_invalid | `apps/hub/tests/test_operations.py`: test_an_entity_of_a_removed_connection_is_not_found |
| test_an_operation_without_an_entity_takes_its_only_connection | §11 connection argument; `apps/hub/tests/test_operations.py`: test_a_connection_operation_runs_on_the_connection_it_targets |
| test_several_connections_need_the_connection_argument | §11 connection argument; `apps/hub/tests/test_operations.py`: test_a_connection_operation_runs_on_the_connection_it_targets |
| test_the_connection_argument_must_run_the_plugin | `apps/hub/tests/test_operations.py`: test_a_connection_of_another_plugin_is_refused |
| test_the_connection_argument_is_a_string | §11 connection argument |
| test_no_running_connection_is_unavailable | `apps/hub/tests/test_operations.py`: test_a_connection_that_does_not_run_is_unavailable |
| test_metadata_stays_known_while_a_plugin_is_down | `apps/hub/tests/test_connections.py`: test_operations_of_a_plugin_with_no_running_connection_are_known |
| test_a_connection_is_attached_once | `apps/hub/tests/test_supervisor.py`: test_a_running_connection_is_not_started_again |
| test_a_plugin_id_is_added_once | `apps/hub/tests/test_operations.py`: test_a_plugin_id_is_installed_once |
| test_a_kernel_operation_runs_for_an_owner_in_the_same_registry | `apps/hub/tests/test_operations.py`: test_a_hub_operation_runs_for_an_owner_on_its_namespace |
| test_a_kernel_operation_takes_no_implicit_connection | `apps/hub/tests/test_operations.py`: test_a_hub_operation_targets_only_its_namespace |
| test_a_kernel_operation_is_owner_only_and_hidden_from_the_agent | `apps/hub/tests/test_operations.py`: test_a_hub_operation_is_owner_only_and_no_agent_tool |
| test_a_kernel_namespace_is_refused_to_a_plugin_and_unknown_ones_to_the_kernel | `apps/hub/tests/test_operations.py`: test_a_hub_namespace_is_refused_to_a_plugin; `apps/hub/tests/test_operations.py`: test_a_hub_namespace_is_neither_a_plugin_nor_taken_twice |

### `hub/tests/test_pages.py`

| v2 case | v3 |
|---|---|
| test_an_owner_gets_every_page_of_a_running_connection | `apps/hub/tests/test_plugin_uis.py`: test_a_plugin_s_ui_is_served_with_its_pages |
| test_a_guest_gets_guest_pages_with_only_the_entities_it_sees | `apps/hub/tests/test_ws.py`: test_a_guest_gets_only_the_pages_for_guests |
| test_a_connection_slice_carries_its_pages_read_again | `apps/hub/tests/test_ws.py`: test_a_stopped_connection_keeps_its_ui |
| test_a_guest_page_shows_its_connection_to_guests | `apps/hub/tests/test_ws.py`: test_a_guest_sees_a_connection_through_a_page_for_guests |
| test_a_connection_with_a_wrong_page_fails_to_start | `apps/hub/tests/test_plugin_uis.py`: test_a_broken_ui_is_not_served_and_shows_in_health |
| test_pages_that_turn_wrong_while_running_keep_the_last_good_ones | §11 `pages()` (a page is in the bundle's manifest, read when the connection starts) |

### `hub/tests/test_pairing.py`

| v2 case | v3 |
|---|---|
| test_a_paired_client_s_cross_origin_post_is_refused | `apps/hub/tests/test_pairing_routes.py`: test_a_paired_client_s_cross_origin_request_is_refused |

### `hub/tests/test_persister.py`

| v2 case | v3 |
|---|---|
| test_a_forgotten_entity_is_not_saved | `apps/hub/tests/test_persister.py`: test_a_removed_entity_is_not_saved_and_its_saved_value_goes |
| test_a_value_of_an_unknown_type_is_skipped | §11 EntityType (every entity comes from a connection, so its type is known) |
| test_restore_skips_unknown_types_and_stale_values | `apps/hub/tests/test_persister.py`: test_restore_drops_a_value_whose_type_is_gone_or_that_no_longer_fits |

### `hub/tests/test_plugin_uis.py`

| v2 case | v3 |
|---|---|
| test_a_plugin_s_ui_is_listed_with_its_connections | `apps/hub/tests/test_ws.py`: test_an_owner_gets_hello_then_sync_of_every_connection_and_entity |
| test_the_screen_plugin_s_ui_sits_in_its_package | `apps/hub/tests/test_plugin_uis.py`: test_a_ui_in_the_plugin_s_own_package_is_found |

### `hub/tests/test_processes.py`

| v2 case | v3 |
|---|---|
| test_a_fatal_exit_shows_in_health_and_is_not_restarted | `apps/hub/tests/test_processes.py`: test_a_fatal_exit_is_a_failure_and_is_not_restarted |
| test_a_connection_stops_its_own_process | §11 unused (`processes.stop` on a connection) |
| test_switching_a_connection_off_or_removing_it_stops_its_units | `apps/hub/tests/test_supervisor_processes.py`: test_disabling_or_removing_a_connection_stops_its_units |
| test_without_systemd_a_connection_with_processes_fails_and_the_hub_runs | `apps/hub/tests/test_supervisor_processes.py`: test_a_broken_user_manager_fails_the_connection_and_the_hub_runs_on |

### `hub/tests/test_routes.py`

| v2 case | v3 |
|---|---|
| test_an_owner_posts_to_a_route_with_its_body | §11 plugin JSON routes (a body is an operation's arguments) |
| test_a_route_without_a_reply_answers_204 | §11 plugin JSON routes |
| test_a_cross_site_post_is_refused | `apps/hub/tests/test_routes.py`: test_a_cross_site_request_is_refused |
| test_a_body_that_does_not_fit_is_refused | `apps/hub/tests/test_operations.py`: test_invalid_arguments_are_refused |
| test_errors_take_the_statuses_of_the_other_routes | `apps/hub/tests/test_routes.py`: test_errors_take_their_statuses |
| test_an_unknown_route_or_plugin_is_404 | `apps/hub/tests/test_routes.py`: test_an_unknown_route_method_or_connection_is_refused |
| test_a_body_over_the_limit_is_refused | §11 plugin JSON routes (a route answers GET only) |
| test_the_kernel_s_api_prefixes_are_known | §11 plugin JSON routes (connection routes live under `/c/`, apart from the hub's) |
| test_a_plugin_that_is_not_single_cannot_have_routes | §11 `single` (every connection may register routes) |
| test_a_plugin_named_like_a_kernel_route_cannot_have_routes | §11 plugin JSON routes (connection routes live under `/c/`, apart from the hub's) |

### `hub/tests/test_screen.py`

| v2 case | v3 |
|---|---|
| test_the_shipped_plugin_is_single_and_plays_media | `plugins/media/tests/test_screen.py`: test_the_shipped_plugin_plays_on_screens |

### `hub/tests/test_screen_watch.py`

| v2 case | v3 |
|---|---|
| test_watch_turns_the_tv_on_and_sends_the_camera_live | `plugins/media/tests/test_screen_watch.py`: test_play_of_a_camera_turns_the_tv_on_and_sends_it_live |
| test_the_app_watches_through_the_hub_s_video_route | `plugins/media/tests/test_screen_watch.py`: test_the_app_watches_over_mse_through_the_media_connection |
| test_a_guest_may_not_watch_a_camera_it_may_not_see | `plugins/media/tests/test_screen_watch.py`: test_a_guest_may_not_play_a_camera_it_may_not_see |
| test_watch_needs_a_video | `plugins/media/tests/test_screen_watch.py`: test_play_needs_a_stream_source |

### `hub/tests/test_smoke.py`

| v2 case | v3 |
|---|---|
| test_imports | `apps/hub/tests/test_smoke.py`: test_the_package_is_typed |

### `hub/tests/test_state.py`

| v2 case | v3 |
|---|---|
| test_set_stores_a_live_value_and_notifies | `apps/hub/tests/test_registry.py`: test_a_state_is_held_and_watched |
| test_update_merges_and_validates | `packages/sdk/tests/test_entities.py`: test_update_refuses_an_invalid_state_and_keeps_the_old_one |
| test_update_needs_a_value | `packages/sdk/tests/test_entities.py`: test_there_is_no_state_before_the_first |
| test_a_failing_listener_does_not_stop_the_others | `apps/hub/tests/test_registry.py`: test_a_failing_watcher_does_not_stop_the_others |
| test_a_removed_listener_hears_nothing | `apps/hub/tests/test_registry.py`: test_a_removed_watcher_hears_nothing |
| test_forget_drops_the_value_silently | `apps/hub/tests/test_registry.py`: test_forget_drops_every_entity_of_the_connection |
| test_forget_connection_drops_only_its_entities | `apps/hub/tests/test_registry.py`: test_forget_drops_every_entity_of_the_connection |
| test_capture_asks_the_value_for_a_step | `packages/sdk/tests/test_entities.py`: test_capture_gives_the_call_that_brings_the_state_back |

### `hub/tests/test_streams.py`

| v2 case | v3 |
|---|---|
| test_urls_programs_and_frames | `packages/media/tests/test_stream_source.py`: test_a_camera_streams_a_feed_and_keeps_its_status |
| test_go2rtc_runs_with_every_published_stream_in_its_config | `plugins/media/tests/test_go2rtc.py`: test_go2rtc_runs_with_every_feed_in_its_config |
| test_the_video_state_follows_go2rtc | `plugins/media/tests/test_go2rtc.py`: test_the_status_follows_go2rtc |
| test_a_frames_source_that_goes_takes_its_list | §11 unused (`Source.frames`); `plugins/media/tests/test_live.py`: test_a_removed_source_takes_its_feed |

### `hub/tests/test_supervisor.py`

| v2 case | v3 |
|---|---|
| test_a_started_connection_publishes_its_entities_and_operations | `apps/hub/tests/test_supervisor.py`: test_a_started_connection_has_its_entities_and_operations |
| test_invalid_settings_are_an_error_without_a_retry | `apps/hub/tests/test_supervisor.py`: test_invalid_stored_settings_are_an_error_without_a_retry |
| test_connections_started_before_run_start_with_it | `apps/hub/tests/test_connections.py`: test_the_load_starts_enabled_rows_and_leaves_disabled_ones |
| test_an_entity_of_an_undeclared_type_is_refused | `apps/hub/tests/test_supervisor.py`: test_an_entity_of_a_type_its_plugin_does_not_list_is_refused |
| test_a_value_of_another_type_is_refused | `packages/sdk/tests/test_entities.py`: test_a_state_of_another_model_is_refused |

### `hub/tests/test_typegen.py`

| v2 case | v3 |
|---|---|
| test_the_cli_prints_the_api_schema_by_the_file_it_generates | `apps/hub/tests/test_typegen.py`: test_the_cli_prints_every_file_by_its_path |
| test_the_tv_app_gets_the_socket_pairing_and_screen_types | `apps/hub/tests/test_typegen.py`: test_the_tv_app_gets_the_socket_s_messages_and_the_pairing_bodies |
| test_a_plugin_s_entity_types_go_to_its_ui_in_the_repository | `apps/hub/tests/test_typegen.py`: test_a_plugin_s_states_and_operations_go_to_its_ui_in_the_repository |
| test_the_automations_ui_gets_the_records_its_queries_return | `apps/hub/tests/test_typegen.py`: test_a_plugin_s_states_and_operations_go_to_its_ui_in_the_repository |
| test_every_message_both_ways_is_in_the_schema | `apps/hub/tests/test_typegen.py`: test_every_message_both_ways_is_in_the_wire |
| test_the_contract_types_values_are_in_the_schema | `apps/hub/tests/test_typegen.py`: test_an_interface_package_s_ui_gets_the_types_its_modules_define |
| test_the_corpus_holds_every_shipped_plugin_and_edge_case_with_valid_values | `apps/hub/tests/test_typegen.py`: test_the_corpus_holds_the_shipped_plugins_and_every_edge_case_with_valid_values |

### `hub/tests/test_video.py`

| v2 case | v3 |
|---|---|
| test_a_published_source_is_a_video_entity_the_hub_keeps | `plugins/media/tests/test_live.py`: test_a_source_s_feed_goes_to_the_engine_and_the_source_learns_its_picture |
| test_the_state_follows_the_engine_while_something_streams | `plugins/media/tests/test_live.py`: test_the_status_follows_the_engine_while_something_streams |
| test_a_stopped_connection_takes_its_streams_from_the_engine | `plugins/media/tests/test_live.py`: test_a_stopped_connection_takes_its_feeds_from_the_engine |
| test_a_removed_video_entity_takes_its_stream | `plugins/media/tests/test_live.py`: test_a_removed_source_takes_its_feed |
| test_a_second_engine_is_refused | `plugins/media/tests/test_media.py`: test_a_second_media_connection_refuses_while_another_runs |
| test_a_plugin_reports_what_is_wrong_with_its_source | `plugins/media/tests/test_live.py`: test_a_source_refuses_viewers_by_raising_from_stream |
| test_without_the_engine_nothing_streams | `plugins/media/tests/test_go2rtc.py`: test_a_missing_program_is_every_streams_error |
| test_mse_relays_messages_both_ways | `plugins/media/tests/test_live.py`: test_mse_relays_the_codecs_up_and_the_segments_down |
| test_mse_refuses_with_the_http_status_as_close_code | `plugins/media/tests/test_live.py`: test_mse_refuses_with_the_http_status |

### `hub/tests/test_ws.py`

| v2 case | v3 |
|---|---|
| test_a_broadcast_reaches_the_clients_of_a_role_that_opened_the_channel | §11 unused (`clients.broadcast` on a connection) |

### `plugins/jellyfin/tests/test_jellyfin.py`

| v2 case | v3 |
|---|---|
| test_the_library_is_a_media_source_everyone_at_home_sees | `plugins/jellyfin/tests/test_jellyfin.py`: test_the_library_is_a_media_library_everyone_at_home_sees |
| test_artwork_is_served_and_cached_by_the_hub | `plugins/jellyfin/tests/test_jellyfin.py`: test_artwork_is_fetched_at_the_width_asked; `plugins/media/tests/test_media.py`: test_artwork_is_fetched_from_the_library_once |

### `plugins/k8s/tests/test_k8s.py`

| v2 case | v3 |
|---|---|
| test_the_cluster_page_reaches_a_guest_in_sync | `apps/web/e2e/cluster.spec.ts`: a guest sees the cluster page; `apps/hub/tests/test_ws.py`: test_a_guest_gets_only_the_pages_for_guests |
| test_the_hub_finds_the_plugin | `plugins/k8s/tests/test_k8s.py`: test_the_hub_finds_the_plugin_and_its_ui |

### `plugins/k8s/ui/src/index.test.tsx`

| v2 case | v3 |
|---|---|
| a second cluster's page draws its own entities and calls with its connection | `plugins/k8s/ui/src/index.test.tsx`: a second cluster's page draws its own entities and calls its own connection |
| no query is called before the page arrives | `packages/ui/src/query.test.tsx`: no call until the target is set |
| a sensor's card is its number; other slots are left to the shell | `plugins/k8s/ui/src/index.test.tsx`: a sensor's card is its number, and no type has a detail |

### `plugins/lgtv/tests/test_lgtv.py`

| v2 case | v3 |
|---|---|
| test_app_names_survive_the_tv_being_off | `plugins/lgtv/tests/test_lgtv.py`: test_app_names_and_levels_survive_the_tv_being_off |

### `plugins/lgtv/ui/src/Remote.test.tsx`

| v2 case | v3 |
|---|---|
| keys follow capabilities | `plugins/lgtv/ui/src/TvDetail.test.tsx`: volume and mute keys show only on a TV that has them; the other keys always |

### `plugins/lgtv/ui/src/TvCard.test.tsx`

| v2 case | v3 |
|---|---|
| controls follow capabilities | `plugins/lgtv/ui/src/TvCard.test.tsx`: a TV without volume or mute shows no keys for them |

### `plugins/news/tests/test_news.py`

| v2 case | v3 |
|---|---|
| test_the_news_page_reaches_a_guest_in_sync | `apps/web/e2e/news.spec.ts`: a guest reads the news page; `apps/hub/tests/test_ws.py`: test_a_guest_gets_only_the_pages_for_guests |

### `plugins/spotify/tests/test_spotify.py`

| v2 case | v3 |
|---|---|
| test_artwork_is_served_and_cached_by_the_hub | `plugins/spotify/tests/test_spotify.py`: test_artwork_comes_from_spotify_s_image_server; `plugins/media/tests/test_media.py`: test_artwork_is_fetched_from_the_library_once |

### `plugins/spotify/tests/test_web_players.py`

| v2 case | v3 |
|---|---|
| test_the_page_shows_the_library_and_every_player_to_guests | `plugins/spotify/ui/src/index.test.tsx`: the manifest's page is for guests and is the page the UI draws |

### `plugins/tapo/tests/test_tapo.py`

| v2 case | v3 |
|---|---|
| test_each_light_found_is_an_entity | `plugins/tapo/tests/test_tapo.py`: test_each_light_found_is_an_entity_with_its_facts |
| test_a_bulb_without_color_has_no_color_capability | `plugins/tapo/tests/test_tapo.py`: test_a_bulb_without_color_has_no_color_facts |
| test_capture_gives_the_step_that_brings_the_light_back | `plugins/tapo/tests/test_tapo.py`: test_a_light_with_an_effect_comes_back_to_it |

### `plugins/tapo/ui/src/Light.test.tsx`

| v2 case | v3 |
|---|---|
| the sliders' bounds come from the light's ranges, without brightness 0 | `plugins/tapo/ui/src/index.test.tsx`: the sliders' bounds come from the light's state, without brightness 0 |
| another light's range moves the bounds | `plugins/tapo/ui/src/index.test.tsx`: another light's ranges move the bounds |
| the card draws only Tapo lights | `apps/web/src/host/Slot.test.tsx`: a card that draws nothing, or no UI's entry for its types, is the shell's placeholder |
| picking a color sends set_light and shows color mode | `plugins/tapo/ui/src/index.test.tsx`: picking a color sends set and shows color mode |

### `plugins/weather/tests/test_weather_alert.py`

| v2 case | v3 |
|---|---|
| test_rain_ahead_pushes_the_alert_line | `plugins/automation/tests/test_automation_weather.py`: test_rain_ahead_sends_the_alert_line |

### `plugins/weather/ui/src/index.test.tsx`

| v2 case | v3 |
|---|---|
| an entity without a value draws nothing; pages and details are not drawn | `plugins/weather/ui/src/index.test.tsx`: an entity without a value draws nothing; the forecast has no detail and the UI no pages |

### `plugins/webcam/tests/test_webcam.py`

| v2 case | v3 |
|---|---|
| test_the_camera_is_published_with_its_format_and_microphone | `plugins/webcam/tests/test_webcam.py`: test_the_camera_s_feed_reaches_the_engine_with_its_format_and_microphone; `packages/ui/vite.test.ts`: lists no pages when it is given none |
| test_without_sound_the_stream_has_none | `plugins/webcam/tests/test_webcam.py`: test_without_sound_the_feed_has_none |
| test_an_unplugged_camera_is_the_stream_s_error_until_it_is_back | `plugins/webcam/tests/test_webcam.py`: test_an_unplugged_camera_refuses_viewers_with_its_error_until_it_is_back |
| test_the_hub_finds_the_plugin | `plugins/webcam/tests/test_webcam.py`: test_the_hub_finds_the_plugin_and_its_ui |

### `plugins/webcam/ui/src/WebcamUi.test.tsx`

| v2 case | v3 |
|---|---|
| the smallest card shows a still; from the default size the card plays live | `plugins/webcam/ui/src/CameraDetail.test.tsx`: the smallest card shows a still; from the default size the card plays live, through the media connection |
| the detail takes a photo from the stream's snapshot | `plugins/webcam/ui/src/CameraDetail.test.tsx`: the detail takes a photo from the media connection's snapshot |

### `web/e2e/shell.spec.ts`

| v2 case | v3 |
|---|---|
| a guest sees no chat or settings | `apps/web/e2e/shell.spec.ts`: a guest sees no chat or settings, and only the pages for guests |

### `web/scripts/entry.test.ts`

| v2 case | v3 |
|---|---|
| scans every plugin UI's sources but its tests, so their classes join the shell's sheet | `scripts/entry.test.ts`: scans every plugin and interface UI's sources but their tests, so their classes join the shell's sheet |

### `web/sdk/src/components/shelter/StreamPlayer.test.tsx`

| v2 case | v3 |
|---|---|
| without WebRTC a camera comes over the hub's MSE socket | `packages/media/src/components/StreamPlayer.test.tsx`: without WebRTC a camera comes as MSE in the body of the hub's mse route |
| an MSE socket the hub refuses falls back to MJPEG | `packages/media/src/components/StreamPlayer.test.tsx`: an MSE route the hub refuses falls back to MJPEG |

### `web/sdk/src/components/shelter/VideoView.test.tsx`

| v2 case | v3 |
|---|---|
| WebRTC first: one offer through the hub, then live and muted | `packages/media/src/components/VideoView.test.tsx`: WebRTC first: one offer through the media connection's operation, then live and muted |

### `web/sdk/src/components/shelter/media-pages.test.tsx`

| v2 case | v3 |
|---|---|
| reports the trimmed text when sent, and nothing for blanks | §11 unused (the SDK's `SearchField`) |
| takes a placeholder of its own and a length limit | §11 unused (the SDK's `SearchField`) |

### `web/sdk/src/components/shelter/media.test.tsx`

| v2 case | v3 |
|---|---|
| offers the players that can play the source's items, the first chosen | `packages/media/src/components/media.test.tsx`: offers the players that can play the library's items, the first chosen |
| asks for a source's home once, and again on reload, keeping the shelves meanwhile | `packages/media/src/components/media.test.tsx`: asks for a library's home once, and again on reload, keeping the shelves meanwhile |

### `web/sdk/src/components/shelter/parts.test.tsx`

| v2 case | v3 |
|---|---|
| takes its bounds from the entity's range | `packages/ui/src/components/shelter/parts.test.tsx`: takes its bounds from the Range in the entity's state |
| is a percent for an entity without the range | `packages/ui/src/components/shelter/parts.test.tsx`: is a percent for an entity without the range: %j |

### `web/sdk/src/source.test.tsx`

| v2 case | v3 |
|---|---|
| a page's query is a call with its connection and args, made again on refresh | `packages/ui/src/query.test.tsx`: a query is a call to its target with its args, made again on refresh |
| data of another kind is an error | `packages/ui/src/components/shelter/data.test.tsx`: of another kind is an error |
| no call until the page arrives | `packages/ui/src/query.test.tsx`: no call until the target is set |
| a reply that is not data is an error | `packages/ui/src/components/shelter/data.test.tsx`: is an error when the reply is not data |

### `web/src/chat/Chat.test.tsx`

| v2 case | v3 |
|---|---|
| step labels name the target and skip ids | `packages/ui/src/steps.test.ts`: step labels name the target and the entities in the arguments, and skip ids |

### `web/src/core/push.test.ts`

| v2 case | v3 |
|---|---|
| a device subscribes with the hub's key through the notify plugin's routes | `apps/web/src/core/push.test.ts`: a device subscribes with the hub's key through the notify connection's operations |

### `web/src/core/store.test.ts`

| v2 case | v3 |
|---|---|
| sync, then live state | `apps/web/src/core/store.test.ts`: entities come with sync and their states with state messages |
| the raw hub value is kept apart from overlays | `apps/web/src/core/store.test.ts`: the hub's value is kept apart from the optimistic patches |
| pages come with sync; a connection slice replaces its own in place | `apps/web/src/core/store.test.ts`: a connection slice replaces that connection's entities in place |
| a call says the person agreed only when the caller says so | `apps/web/src/core/store.test.ts`: a call names its target and says the person agreed only when the caller says so |

### `web/src/core/view.test.ts`

| v2 case | v3 |
|---|---|
| entities shown on a page are left off home, and empty rows go | §11 `pages()` (a page names no entities, so the catalog offers every entity that has a size); `apps/web/src/core/view.test.ts`: a connection without entities makes no row |

### `web/src/dashboard/dashboard.test.ts`

| v2 case | v3 |
|---|---|
| offers sized types, and every entity of a plugin with no UI or a failed one at the fallback's sizes | `apps/web/src/dashboard/dashboard.test.ts`: offers the sized types, and every entity no loaded UI draws at the placeholder's sizes |

### `web/src/host/CardFrame.test.tsx`

| v2 case | v3 |
|---|---|
| a light that is off, or offline, or a plugin without tone draws no tone | `apps/web/src/host/CardFrame.test.tsx`: a light that is off, or offline, or an entry without tone, or no entry draws no tone |

### `web/src/host/Slot.test.tsx`

| v2 case | v3 |
|---|---|
| a card that draws nothing, or a module without the slot, is the shell's placeholder | `apps/web/src/host/Slot.test.tsx`: a card that draws nothing, or no UI's entry for its types, is the shell's placeholder |

### `web/src/mobile/Shell.test.tsx`

| v2 case | v3 |
|---|---|
| is hidden in the chat, and when nothing plays | `apps/web/src/mobile/Shell.test.tsx`: is hidden in the chat, when nothing plays, and while no media connection runs |
| sits in the header and opens Now Playing in a popover | `apps/web/src/mobile/Shell.test.tsx`: sits in the header and opens Now Playing in a popover, which Stop closes |
| finds a page, an entity and a scene | `apps/web/src/mobile/Shell.test.tsx`: finds a page, an entity, whose detail it opens, and a scene |
| a card opens its plugin's page at a place in it, closing the detail it is in | `apps/web/src/mobile/Shell.test.tsx`: a card opens its connection's page at a place in it, closing the detail it is in |
| the detail opens once the plugin's UI is in, at the plugin's size | `apps/web/src/mobile/Shell.test.tsx`: the detail opens once the plugin's UI is in, at the entry's size |

### `web/src/mobile/settings/Connections.test.tsx`

| v2 case | v3 |
|---|---|
| lists the connections a person can change, with their health problems | `apps/web/src/mobile/settings/Connections.test.tsx`: lists the connections with their health problems, each call to the connections namespace |
| adding offers only plugins that take connections, and an empty id lets the hub choose | `apps/web/src/mobile/settings/Connections.test.tsx`: adding swaps the form for the chosen plugin, and an empty id lets the hub choose |
| connect starts the login and sends the browser to the provider | `apps/web/src/mobile/settings/Connections.test.tsx`: a setup action is a button named by its description; an OpenUrl result opens in the browser |
| a healthy account offers to reconnect; other plugins and stopped connections offer nothing | `apps/web/src/mobile/settings/Connections.test.tsx`: a connection that does not run offers no setup action (the button's label is now the action's description, §4.7, so there is no Connect or Reconnect of its own) |
| a refused login stays on the screen and tells the person why | `apps/web/src/mobile/settings/Connections.test.tsx`: a refused setup action stays on the screen and tells the person why |

### `webos/app/src/LivePlayer.test.tsx`

| v2 case | v3 |
|---|---|
| a live picture plays over the hub's mse socket, named and marked live | `apps/tv/app/src/LivePlayer.test.tsx`: a live picture plays through the media connection's mse route, named and marked live |
| paused, the socket closes; resumed, the picture starts again at the live edge | `apps/tv/app/src/LivePlayer.test.tsx`: paused, the request is aborted; resumed, the picture starts again at the live edge |

### `webos/app/src/live.test.ts`

| v2 case | v3 |
|---|---|
| it opens the hub's mse socket and offers the codecs it can play | `apps/tv/app/src/live.test.ts`: it asks the media connection's mse route for the codecs it can play |
| segments are appended one at a time, in order | `apps/tv/app/src/live.test.ts`: the source buffer takes the body's content-type, and its chunks one at a time, in order |
| a refusal from the hub is lost with its reason, once | `apps/tv/app/src/live.test.ts`: a refusal is lost with the hub's reason, once |
| an error from the engine is lost with its words; a frame that isn't JSON is ignored | `apps/tv/app/src/LivePlayer.test.tsx`: a picture that breaks off ends with the stream source's error from its state |
| a codec this TV can't play is lost | `apps/tv/app/src/live.test.ts`: a type this TV can't play is lost |
| stopping closes the socket, and its close is not a loss | `apps/tv/app/src/live.test.ts`: stopping aborts the request, and its end is not a loss |

## 6. The architecture against the code

Slice 38c checked each decision V1–V18 and each section of `docs/architecture.md` against
the code. Each row names the code and a test that pins it. "Fixed" names a difference the
slice found and the side it changed.

### Decisions

| # | Code | Test | Result |
|---|---|---|---|
| V1 | `apps/hub/` names no plugin and no domain; each plugin's sample settings for the SDK's corpus of forms are its `tests/form_values.json` (§4.8) | `apps/hub/tests/test_form_plugins.py::test_the_hub_names_no_plugin`, `apps/hub/tests/test_typegen.py::test_a_plugin_s_form_values_put_it_in_the_corpus`, `scripts/check_layers.py` | Fixed (code): `shelter.forms.corpus` named each shipped plugin with its sample settings; they moved into the plugins. One sanctioned exception names v2's built-in plugins as history: v2's migrations (§5.7). The second, `kernel/src/shelter/import_v2/`, the one-shot cutover (§10), went with the command after the cutover (`08318ea`) |
| V2 | plugins import `shelter_core` and `shelter_media` only | `scripts/check_layers.py` | As described |
| V3 | `packages/sdk/src/shelter_core/entities.py` | `packages/sdk/tests/test_entities.py` | As described |
| V4 | `packages/media/` | `packages/media/tests/`, `scripts/check_layers.py` | As described |
| V5 | the `features` models; `None` fields | `packages/media/tests/test_media.py` | As described |
| V6 | `apps/hub/src/shelter/operations/` | `apps/hub/tests/test_operations.py` | Fixed (code): the wire's `call.target` said "an entity id or a connection id"; it names the hub namespace too |
| V7 | `apps/hub/src/shelter/operations/proxies.py` | `apps/hub/tests/test_proxies.py` | As described |
| V8 | `packages/sdk/src/shelter_core/events.py` | `packages/sdk/tests/test_entities.py`, `apps/hub/tests/test_ws.py` | As described |
| V9 | `apps/hub/src/shelter/db/store.py`; no plugin has SQL | `apps/hub/tests/test_store.py` | As described |
| V10 | `apps/hub/src/shelter/config.py` | `apps/hub/tests/test_config.py` | As described |
| V11 | `packages/sdk/src/shelter_core/oauth.py`, `catalog.py` | `packages/sdk/tests/test_oauth.py`, `packages/sdk/tests/test_plugin.py` | As described |
| V12 | `apps/hub/src/shelter/routes.py` | `apps/hub/tests/test_routes.py` | Fixed (test): routes match in the order they were added; no test pinned it |
| V13 | `packages/media/src/shelter_media/stream_source.py` | `packages/media/tests/test_stream_source.py`, `plugins/media/tests/test_live.py` | As described |
| V14 | `apps/hub/src/shelter/supervisor/` | `apps/hub/tests/test_supervisor.py` (the run-once cases), `apps/web/src/mobile/Shell.test.tsx` | As described |
| V15 | `apps/web/src/host/Slot.tsx` | `apps/web/src/host/Slot.test.tsx` | As described |
| V16 | `packages/media/` | `scripts/check_layers.py` | As described |
| V17 | `apps/hub/src/shelter/typegen/` | `apps/hub/tests/test_typegen.py`, `make check` (`typegen.ts --check`) | As described |
| V18 | `apps/hub/src/shelter/db/migrations/` | `apps/hub/tests/test_database.py` | As described |

### Sections

| § | Code | Test | Result |
|---|---|---|---|
| 1, 2 | — | — | The decisions above |
| 3 | the repository | `scripts/check_layers.py` | As described |
| 4.1 | `packages/sdk/src/shelter_core/plugin.py`, `connection.py` | `packages/sdk/tests/test_plugin.py`, `packages/sdk/tests/test_connection.py` | As described |
| 4.2 | `packages/sdk/src/shelter_core/entities.py` | `packages/sdk/tests/test_entities.py` | As described |
| 4.3 | `packages/sdk/src/shelter_core/operations.py`, `specs.py`, `catalog.py` | `packages/sdk/tests/test_operations.py`, `packages/sdk/tests/test_plugin.py` | As described |
| 4.4 | `apps/hub/src/shelter/supervisor/door.py`, `operations/catalog.py` | `apps/hub/tests/test_door.py`, `apps/hub/tests/test_catalog.py` | As described |
| 4.5 | `apps/hub/src/shelter/routes.py`, `http/`, `channels/` | `apps/hub/tests/test_routes.py`, `apps/hub/tests/test_connection_channels.py` | Fixed (test), as V12 |
| 4.6 | `apps/hub/src/shelter/db/store.py` | `apps/hub/tests/test_store.py` | As described |
| 4.7 | `packages/sdk/src/shelter_core/oauth.py` | `packages/sdk/tests/test_oauth.py`, `plugins/spotify/tests/test_spotify.py` | As described |
| 4.8 | `plugins/*/` | `scripts/check_layers.py` | As described |
| 5.1 | `apps/hub/src/shelter/supervisor/` | `apps/hub/tests/test_supervisor.py`, `apps/hub/tests/test_connections.py` | Fixed (code): a connection whose stored settings no longer validate is in `error` without an attempt, and its restored entities stayed `restored`; now they are `offline`, as after any start that failed |
| 5.2 | `apps/hub/src/shelter/registry/` | `apps/hub/tests/test_registry.py`, `apps/hub/tests/test_persister.py` | As described |
| 5.3 | `apps/hub/src/shelter/operations/` | `apps/hub/tests/test_operations.py`, `apps/hub/tests/test_proxies.py` | As described |
| 5.4 | `apps/hub/src/shelter/sessions/`, `wire.py` | `apps/hub/tests/test_ws.py`, `apps/hub/tests/test_outbox.py` | Fixed (code), as V6 |
| 5.5–5.7 | `apps/hub/src/shelter/auth/`, `processes/`, `db/`, `config.py` | `apps/hub/tests/test_pairing.py`, `apps/hub/tests/test_processes.py`, `apps/hub/tests/test_database.py`, `apps/hub/tests/test_config.py` | As described |
| 6 | `packages/media/src/shelter_media/` | `packages/media/tests/` | Fixed (doc): an optional `relay` or `image` refuses with `not_found`, since it serves a route's bytes; only the optional operations refuse with `invalid_arguments` |
| 7.1 | `plugins/agent/` | `plugins/agent/tests/` | Fixed (code): the agent connection had a `runs` query that §11 lists as not carried over and no client reads; it is gone |
| 7.2 | `plugins/media/` | `plugins/media/tests/` | Fixed (code): the screen's id, below |
| 7.3 | `plugins/automation/` | `plugins/automation/tests/` | As described |
| 7.4 | `plugins/notify/` | `plugins/notify/tests/` | As described |
| 8 | `apps/web/`, `packages/ui/`, `packages/media/`, `apps/web/scripts/typegen.ts` | `apps/web/src/host/*.test.tsx`, `apps/web/scripts/typegen.test.ts` | As described. `docs/ui.md`'s title and status line name v2's documents; slice 39b renames the documents and fixes them (its entry) |
| 9 | `plugins/media/tests/live_doubles.py`, `scripts/check_layers.py` | `scripts/test_check_layers.py` | As described |
| 10 | `kernel/src/shelter/import_v2/` (removed after the cutover) | `kernel/tests/test_import_v2.py`, `tests/test_cutover.py` (removed with it) | As described |
| 11, 12 | — | §1 to §5 of this file | Fixed (code), as 7.1 |
| 13 | — | — | Fixed (doc): both open points were settled; §13 says so |

### The screen's id

A TV's screen was `media.<local id>` when the TV's connection id was any installed plugin's
id. An owner who named an LG TV's connection `spotify` gave its TV the screen `media.tv`,
which the `lgtv` connection's TV had too, so the two screens replaced each other on every
sync. v2 compared the connection id with the TV's own plugin. v3 does that again: the plugin
is the package of the TV's first type id, which the registry keeps while the connection is
down. §7.2 records the rule;
`plugins/media/tests/test_screen.py::test_a_tv_whose_connection_has_another_plugin_s_id_keeps_its_own_screen`
pins it.

### The supervisor of 32a and 33a

Read again against §5.1 and §5.2:

- `Registry.stopped` takes a stopped connection's entities offline: those it added and the
  restored ones it did not add (`test_a_failed_first_start_leaves_the_restored_entities_offline`).
  `Host.close` calls it once the connection has stopped, before the status changes
  (`test_a_status_changes_once_the_connection_s_entities_are_offline`). The one gap, invalid
  stored settings, is fixed above
  (`test_invalid_stored_settings_leave_the_restored_entities_offline`).
- `PluginInfo.connections` lists the running connections in the order they were added (the
  rows' `created_at`), then the starting ones by the count of their last start
  (`attempts.py`, `Supervised.began`). The run-once cases of `apps/hub/tests/test_supervisor.py`
  pin each order.
- `Attempts.retry_others` restarts the connections of the same plugin in `error` when one is
  disabled or removed, so one that refused does not wait out its backoff
  (`test_a_plugin_that_runs_once_refuses_while_another_of_its_connections_runs`).
