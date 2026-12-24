# IPTV Player v2

Static release candidate. Keep this folder at `iptv/v2/` alongside the original player. Open over HTTPS or use loopback HTTP for local work. No build, account, API server or runtime package installation is required. Browsers without service workers can use the player online.

## Run and verify

For a plain local preview run the following from the checkout root, then open [the player](http://127.0.0.1:3000/iptv/v2/).

```sh
python3 -m http.server 3000 --bind 127.0.0.1
```

For deterministic tests keep the supplied private `iptv-v2-handoff` next to the checkout. From that folder run the following, adjusting the checkout name if needed.

```sh
python3 -B tools/check.py
python3 -B tools/serve.py --app ../toasted.github.io/iptv/v2
```

Use Node 24, Playwright 1.62.1 and Chromium with H.264/AAC support. From `iptv/v2/` in a second terminal run the following. Skip `npm ci` if this Playwright version is already available.

```sh
npm ci --ignore-scripts
npm test
npm run browser
node tests/daily.cjs
node tests/controls.cjs
node tests/health.cjs
node tests/collections.cjs
node tests/guide.cjs
node tests/guide-sources.cjs
node tests/guide-desktop.cjs
node tests/navigation.cjs
node tests/performance.cjs
node tests/offline.cjs
```

The browser harness uses the actual app at [the nested test path](http://127.0.0.1:8765/iptv/v2/) with isolated config and no outside requests. Set `CHROMIUM` if Chromium is outside `/usr/bin/chromium`. Set `FIXTURES` to an absolute fixture directory for Node tests or `EVIDENCE` to a private screenshot directory to override the sibling defaults. Screenshots and timings default to the private handoff's `M6/` directory. Keep test data and screenshots out of the public project.

The last command uses its own temporary browser profile and local server. It needs the original `iptv/index.html` and `pt2.html` alongside v2. Set `M2_ROOT` to the directory containing an extracted earlier `iptv/v2/` to verify playback again after worker removal. The script reports OS installation separately when unsupported. For Linux with Chromium's virtual display, use `VIRTUAL_DISPLAY=1`.

For a manual failure test, open that same test path and add `http://127.0.0.1:8765/fixtures/catalogue.m3u` from **Add playlist**. Play Metro, then Manifest Missing and use Return. Choose Try Another Feed and switch to its alternative. The loopback URLs work only with the matching loopback host.

## Watch

- A fresh profile opens the Canada collection. Choose All sources to broaden it. One click on a station tunes it. The initial mountain scene is idle artwork. The first start is muted.
- Use Filters for source, genre, language, country and local playback status. Choices within a group use OR. One feed must satisfy all groups. A few Canadian stations appear first, followed by the directory in name order.
- Tap the video to reveal playback controls. On touchscreens they stay visible for four seconds after interaction while playing. Pause keeps the controls visible. In portrait use the speaker button for mute and the phone buttons for volume.
- Use the arrow keys to focus a row, then Enter to tune. Use `/` to search, `M` for mute, `F` for fullscreen, `P` for the previous successful station and `I` for stream info. Space toggles playback outside controls. Escape dismisses sheets. The panel button toggles the directory in short landscape.
- Stream info separates listed resolution from decoded size. Try a different feed or Return after a failure. HTTPS, CORS, format, device and regional restrictions can affect playback.
- The app reads the Canada, USA, UK and Sports directories from [IPTV-org](https://iptv-org.github.io/iptv/). Failed refreshes keep usable snapshots. Insecure HTTP links are skipped. Public snapshots normally refresh after 12 hours. A snapshot missing sensitive links is refilled on the next open.
- Add trusted HTTPS M3U playlists, a single HLS URL or a UTF-8 local directory with absolute media links. A local file cannot be read again without choosing it again. Preview before saving. Directories are limited to 10 MiB, 50,000 entries and 32 KiB per line. Remote reads time out after 15 seconds.

## Channel health

Open **Sources → Channel health** or tap the pulse icon by the station count. The initial network profile is **Home**. Use **Manage → Add profile** for another connection such as **US VPS**. When switching Tailscale exit nodes, change the connection on your device, select the matching profile here, then retune. The player does not change the network, detect your location or contact an IP lookup service.

Playing a channel updates its result under the profile selected when tuning. No scan starts automatically. Choose one enabled playlist, all enabled playlists, favourites or **Retry failed, restricted or unclear**. Select **Scan channels**, review the number of unique feeds and method, then select **Start scan**.

- **Quick check** reads up to 16 KiB of each response and cancels the read when it can classify the feed. A recognised HLS playlist or media response is **Reachable** for six hours. This check skips redirects and makes no requests for referenced media segments.
- **Muted playback test** uses the player engine and requires the media clock to advance. A **Working** result lasts 24 hours. Stop the current channel first. Test a few favourites over Wi-Fi before checking a large directory. Playback can use substantial data.
- **Failed** includes missing playlists or segments. A scan retries a missing resource or server error once before marking it failed. **Restricted** means the provider denied access, which may depend on the network or login. **Unclear** includes redirects during quick checks, timeouts, blocked browser access and unsupported formats. These results expire after 30 minutes. Expired results return to **Untested**.
- Tap a count for details or use **Filters → Works on this network**. **Hide failed and restricted feeds for 30 minutes** is reversible and applies to the selected profile’s current results. Other feeds for the same station stay available. A status filter can reveal the hidden feeds. Playlists and favourite selections stay intact.
- Feeds are checked one at a time. Pause, resume or cancel from the progress screen. Going offline, switching away or receiving an HTTP 429 response pauses a scan. Closing the screen stops outstanding work. Scan playback leaves watch history and the main player alone.
- Profile names and the selected profile are local preferences. Results are session-only unless you enable **Remember results on this browser**. Only eligible saved public feeds can retain results. The health record contains random identifiers, status and time, with no feed addresses. **Manage → Edit** clears one profile’s results or removes an extra profile. Disabling the remember option clears saved observations. Backups exclude profiles and results.

Use trusted playlists and only check feeds you may access. Providers can see your connection. The scanner skips non-HTTPS entries, embedded credentials and recognised local addresses except same-origin loopback test fixtures. The browser controls DNS, redirects during playback and some nested requests. A network-specific result cannot predict availability from other devices or regions.

## Source library

Open **Sources → Source library** or **+ → Browse source library**. Browsing the list makes no requests to the listed providers. Choose **Preview** to fetch one directory and review counts, skipped entries and a sample of channels. These counts describe playlist entries. Playback depends on the individual stream, browser and region. **Add collection** selects the list and leaves any current stream playing.

- [Free-TV](https://github.com/Free-TV/IPTV) offers Canada, USA, United Kingdom and Worldwide. [Kodinerds](https://github.com/jnk22/kodinerds-iptv) offers International and USA & UK. Adding a regional list and the larger list from that provider can duplicate channels in All sources.
- For [TDTChannels](https://www.tdtchannels.com/listas), choose **Import → Download TV playlist**, save the file and select it with the file picker. Review the provider's [personal use terms](https://www.tdtchannels.com/aviso-legal/). Use only channels you have permission to watch.
- Each collection starts as a session choice. Select **Remember on this browser** before adding an eligible public list to keep it. For the six public directory addresses, the player can store a subset of public entries and fetch temporary links again on reopen. If that fails, use **My sources → Refresh** or reopen after a minute to retry. Local files and manually entered lists with potentially sensitive data remain session-only.
- Select **Added** or **Disabled** to manage a collection. The library recognises a manually added directory by its exact URL even if you renamed it. Use **My sources** to rename or refresh it. Backups can include saved public directory addresses if you opt in. Restored directories start disabled.

## Regional TV guides

Choose **TV guide** and select one or more regions. **Preview guide** shows automatic matches across all enabled playlists, programmes on now and a sample of matched stations. **Use guide** applies the combined schedule. A fresh profile suggests Canada. The picker also recognises a selected USA or UK playlist. Opening it makes no guide requests.

- Canada combines selected [EPG.pw](https://epg.pw/xmltv.html?lang=en) listings including CBC editions, CP24 and The Weather Network with [Pluto TV Canada](https://i.mjh.nz/PlutoTV/).
- USA combines [PBS](https://i.mjh.nz/PBS/) stations by call sign with Pluto TV USA.
- United Kingdom combines selected EPG.pw listings including BBC editions and Channel 4 with Pluto TV UK.

Preview downloads two compressed XMLTV feeds per selected region directly in the browser. i.mjh.nz can redirect to GitHub. These are third-party listings for personal viewing. Check [EPG.pw terms](https://epg.pw/terms.html) before use. The app does not bundle provider schedules. Availability varies. EPG.pw matches use a reviewed numeric ID and display name pair in `src/guide-sources.js`. Pluto TV matches require the exact channel ID from a recognised feed address. Use **Guide settings → Link guide channels** to override automatic links.

The reader normally runs in a browser worker. If the browser blocks the worker, the player reads the same XMLTV data in small batches in the tab. You can cancel either import. Provider access, privacy checks and size limits are the same for both paths.

Regional guides are session-only until you check **Remember this public guide on this browser** before choosing **Use guide**. The schedule shows **Saved on this browser** once storage confirms the write. If the browser denies storage, the schedule remains usable in this tab. Saved choices refresh after 12 hours while the player is open or when it returns to the foreground. A failed refresh keeps still-valid listings for the affected provider. **Guide settings → Replace guide** lets you change regions or switch to a custom source. Confirming a replacement clears manual links and open reminders. A custom URL or file is a separate choice and clears regional selection in the form.

## Daily use

- **Sources** lets you refresh, disable, rename, replace or remove playlists. Replacing a custom list in place keeps its identity. **Settings → Manage channels** reorders favourites, relinks unavailable favourites and restores hidden channels. Hide a channel from **Stream info**.
- **Playback options** offers a 15, 30, 60 or 90 minute sleep timer. Quality, captions, audio and picture-in-picture depend on the feed and browser. Use **Stream info → Save diagnostics** for a redacted status report. A dash indicates unavailable data. Automatic feed switching is off by default. If enabled, it tries at most one matching public alternative within the recovery deadline.
- **TV guide** accepts a trusted XMLTV file or browser-readable HTTPS feed. Gzip needs browser decompression support. The limits are 32 MiB after decompression and 100,000 programmes. Preview coverage before importing. Use **Guide settings** for time zones and manual links. The grid and phone list show up to 48 hours of supplied listings. Reminders require the player to stay open. A saved URL can refresh automatically. A saved local file needs manual replacement.
- **Settings → Living-room mode** enlarges the controls and focus ring. Use arrows to move, Enter or OK to tune and Escape or Back to dismiss a sheet. The browser may reserve some keys.
- **Settings → Backup and restore** exports favourites, hidden stations, preferences and saved guide links. Only opt in to including trusted public playlist addresses. A JSON backup may be up to 1 MiB. Imported sources start disabled. Restore previews any conflicts and lets you merge or confirm replacement of saved favourites and links.

## Offline files and updates

On a supported browser use **Settings → Installation and offline files** or the browser's install menu. The worker is scoped to this folder. It caches the versioned player shell, with an explicit list in `sw.js`. A stored directory can reopen offline. Streaming requires connectivity. The player never adds streams, keys, guide downloads or arbitrary requests to its offline cache.

Leave an update pending until you finish watching. **Update and reload** stops playback in that tab. **Remove offline files** unregisters only this worker and removes its named caches. Close all player tabs to release old clients. Removing a home-screen icon is separate from clearing local data.

When changing shell files, update the allowlist and bump the cache revision in `sw.js`. Keep an earlier static copy. To revert to a build without a worker, restore only this folder and temporarily serve a copy of `tests/cleanup-worker.js` at the previous `sw.js` URL. Leave that URL available for returning browsers. Verify unregistration and close old tabs before checking the restored build. The cleanup worker preserves local preferences and other projects.

## Privacy

Custom sources default to this session. Only explicitly remember public data. Runtime URLs, media requests and redirects may be visible to the browser and providers. Sensitive link detection is conservative and cannot identify every credential. Never enter provider secrets. Public directories, nearby built-in logos and user-selected playback contact third parties. Custom logos stay off. Static hosting cannot constrain every native player or nested HLS request.

Saved data is device-local in IndexedDB `toasted.iptv.v2`. Other apps on the same origin can technically read it. Blocked storage falls back to memory and browser eviction can remove data. Settings can disable or clear history, review old same-host favourites without writing the cookie, or reset only v2. Old position-based matches require confirmation. Provider renames can break identity for channels without external IDs. Use the backup control before resetting. Session playlists and their activity are excluded from backups. The optional guide contacts only the selected feeds and their redirects. Enabling persistent listings stores schedule data locally on this shared origin.

## Dependencies and data

- [hls.js 1.6.16](https://registry.npmjs.org/hls.js/-/hls.js-1.6.16.tgz), Apache 2.0. The unmodified `dist/hls.min.js` and upstream licence are in `vendor/`. SHA-256 of the script is `442f599c34f103c3355b375a23bdff560592d7117d09a8c847242ea3de2d40e0`.
- [Inter Variable Latin 5.2.8 from Fontsource](https://www.npmjs.com/package/@fontsource-variable/inter/v/5.2.8), SIL OFL 1.1. The local Latin weight file and licence are in `vendor/`.
- [sax 1.4.3](https://www.npmjs.com/package/sax/v/1.4.3), Blue Oak Model License 1.0.0. The local `lib/sax.js` is wrapped with a module-local exports object and a default export for the XMLTV reader. The wrapped file SHA-256 is `f616bf8c3718d9f4957c3d190d9c2bc9550c593b755757fba50ae977855e7aeb`.
- To update a dependency, use `npm pack --ignore-scripts` with the exact new version outside the project, verify the package, replace the matching file and licence, update version and checksum here, then rerun the tests above. Playwright is development-only and pinned in the lockfile.
- `assets/metadata.json` contains public country codes, language codes and aliases matched to exact provider IDs on 23 December 2026. Unmatched records retain declared data or Unknown. To refresh, put public [channels.json](https://iptv-org.github.io/api/channels.json), [feeds.json](https://iptv-org.github.io/api/feeds.json) and the four directory files named `ca.m3u`, `us.m3u`, `uk.m3u`, `sports.m3u` in an external directory. Run `node tests/metadata.js /path/to/directory` here. No stream locators are included in this metadata file.
