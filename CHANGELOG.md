# Changelog

Notable changes to Jellyfied. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/). The version you are running is
shown in the account menu and on the login screen.

## [Unreleased]

### Added
- **Calendar** in the sidebar, between Home and Favorites: the episodes of your shows that air in
  the next four weeks, by day, with a play button for those already in the library, and a Missing tab
  with the episodes that have aired but aren't in the library, by show and season. It shows your
  favorite shows, or all shows.
- **Library health** in the server dashboard: checks the video libraries for files the server
  couldn't read, films, shows and episodes that are in the library more than once, films and shows
  that aren't identified or have no poster, backdrop or overview, and videos without trickplay
  images in libraries that make them. Each item can be opened, or refreshed (or its trickplay
  images made again) from the list. Libraries your account doesn't have access to are skipped, and it
  says so.
- **Original language** can be chosen as the preferred language under Account settings → Playback,
  next to the specific languages, for audio and for subtitles separately. It needs Jellyfin 12 or
  newer.

### Changed
- Artists, album artists, studios, genres and tags are edited one per line, no longer separated by
  commas.
- Removing a folder from a library, removing a user's password and deleting a picture ask first.
- Menus can be used with the arrow keys, and Tab stays inside an open dialog.
- The library health check stops when its page is left.
- Choosing a preferred audio language turns off "Play default audio track regardless of language",
  which would play the file's default track instead.
- The rest of the interface's text is translated: credits, playback info, and messages about saved
  settings.

### Fixed
- Stopping a video no longer resets where it was left to the beginning.
- Saving an item's metadata no longer splits names that contain a comma, such as "Earth, Wind & Fire".
- A video that falls back to transcoding, or is tried again, continues where it was, with the audio
  and subtitles that were chosen.
- An episode that starts by itself no longer plays without sound when the browser can't decode its
  audio and no audio track in the file is marked as default. The audio track remembered for a show is
  also used for the next episode.
- The player and the library and item pages stay open when loading their details again fails.
- SyncPlay: after a lost connection, the app joins its group again and catches up.
- Playing from a season's or an album's list starts it for the SyncPlay group, or on the device
  picked with Play on.
- Long selections and queues (more than about 200 items) work: adding them to a playlist or
  collection, playing them together, and playing them from another device.
- A library in random order shows every title once, also when it has more than 100.
- Shows and seasons with more than 500 episodes continue at the next episode, not at the first.
- Preferences changed on one device no longer undo what another device changed since, and saving the
  playback preferences no longer undoes a new order of the libraries.
- A language or volume normalization set back to its default no longer returns from another device
  that still had the old choice.
- Preferences changed offline or right before the app is closed are kept, and sent to the account the
  next time. If another device changed the same preference in the meantime, that change counts.
- Accounts added, locked with a PIN or removed in one tab stay that way when another tab is used.
- Music: a song that doesn't play is named and skipped instead of silently ending the queue, a song
  that is in the queue twice plays twice, and the media keys work again after a video was watched.
- A video that is in the queue twice no longer makes the queue start over, and a subtitle track that
  is slow to load no longer appears after another choice was made.
- Long sessions no longer end at the third picture that couldn't be decoded.
- The volume of another device follows the slider while it is dragged.
- The bar for playing on another device no longer crashes on slower devices. The end time and the
  sleep timer in the player had the same problem.
- SyncPlay: the music queue plays and removes the right song when the group's queue also has videos,
  or has a song twice.
- Favorites, a library's recommendations, the search box and the dashboard's playback settings say so
  when they couldn't be loaded, instead of looking empty or loading forever.
- Dashboard: editing a user no longer loses changes when the user is loaded again, number fields can
  be emptied to type another number, signing out all devices goes on when one fails, an access
  schedule can't end before it starts, and an item in two libraries is no duplicate of itself.
- Intros and other segments that weren't changed are saved exactly as they were.
- The Missing tab of the calendar lists everything, also with more than 3000 episodes.
- IPTV: one bad address no longer hides a whole channel list, a changed guide address is used right
  away, and guides without end times work.
- Buttons that only appeared under a mouse pointer can be seen on touch screens.
- Deleting an item that was opened by its address goes to the home page instead of out of the app.
- A person's page shows all their films and shows.
- Videos no longer stall for up to a minute when Docker loses a connection to Jellyfin on the same
  machine: connections are kept and used again, and one that hangs is replaced within seconds.

### Security
- The sign-in is only sent along with subtitles that come from the Jellyfin server itself.
- Wrong PINs that are tried at the same time each count towards the limit.

## [1.9.0] - 2026-12-20

### Added
- **IPTV**: television channels from the internet, under Libraries. Administrators add channel lists
  (M3U) under Dashboard → IPTV; the channels of all lists are shown together, with a search, filters
  for category and country, and what is on now where there is a programme guide. Channels play
  straight from their broadcaster to the browser, with the stream's own subtitles, sound tracks and
  qualities, or through the server for those that are blocked or don't play directly. Off until it
  is switched on, and it needs the container.

### Fixed
- **AirPlay** to TVs and other devices that aren't made by Apple no longer fails with "Media failed to
  decode". While AirPlay is on, videos are sent as H.264 in SDR with stereo AAC sound, which any
  AirPlay device plays, and the player switches back to the full quality when AirPlay is turned off.

## [1.8.0] - 2026-12-03

### Added
- **Year in review**: in December and January, each user can look back on what they watched most in
  Jellyfied that year: shows, films, genres, months, longest day, biggest binge, and what kind of
  viewer it makes them. It is worked out from the same playtime as Your stats, and ends with the year
  as a film poster to share, save or copy. The home page and the account menu lead to it.
- A **Debug** page in the server dashboard, where administrators can open the year in review at any
  time, with their own playtime or a made-up year from the library's titles.
- **Volume normalization** in the music player: loud songs are turned down to about the level of the
  rest, from the loudness Jellyfin 10.9+ measures. Per song (the default), per album, or off, under
  Account settings.
- **Notifications**: a bell in the top bar tells you about new episodes of your favorite shows and
  new albums by your favorite artists, from the last month. Opening it marks them read, on all your
  devices.
- **Arrow-key, TV remote and gamepad navigation**: the arrow keys (or a remote's D-pad, or a
  gamepad) move the focus between the things on screen, and Enter opens them. On by itself for TV
  browsers, the Jellyfin Android app and once a gamepad is used; can be switched on or off under
  Account settings → This device.
- **Play later**: put films, shows and episodes aside from their menu (or the bookmark button on
  their page) and find them in a Play later row on the home page. It follows your account like your
  other preferences, and what you have watched leaves the list by itself.
- **Libraries left out of users' stats**: on each library under Server dashboard → Libraries, an
  administrator can switch off "Counted in users' stats", which leaves its films and episodes out of
  everyone's Your stats and year in review (and the comparisons), also for what was played before.
  The dashboard still counts every library. Needs the container; music libraries can't be left out,
  since music time is only kept as a daily total.
- **Find subtitles**: search the server's subtitle providers (OpenSubtitles and other plugins) for a
  film or episode, from its menu or from the player's subtitle menu, and download one. From the
  player, the new subtitle is switched on once the server has added it. Needs administrator rights
  or the subtitle-management permission.

### Changed
- Through January, playtime is kept for all of the year before instead of the last twelve months.

### Fixed
- The year in review and Your stats no longer fail with "Your session has expired" for users who
  can't open a library the administrator left out of the stats.
- Dialogs opened from the player in full screen are shown over it instead of behind it, and keys
  pressed in them no longer reach the player.
- The server dashboard names the operating system and architecture again. Jellyfin no longer sends them
  (the system is empty, the architecture always X64), so they are read from the log of its last start,
  or at least the platform from its folders.
- Birthdays, air dates and the year a show ended no longer show as the day (or year) before in time
  zones west of UTC, and people born before 1900 have a birthday.
- A setting changed while the account's settings were being fetched is no longer undone, and one that
  could not be sent is kept for the next time.
- Escape closes one thing at a time: a menu in a dialog, or a dialog on top of another, before the
  dialog itself.
- The arrow keys on the seek bar no longer skip twice, the seek bar lets go when the browser takes the
  pointer away, and a swipe or tap the system interrupts no longer counts.
- A new password has to be typed twice; leaving the second field empty skipped the check.
- Playing a song that is in a playlist more than once starts at the entry that was picked.
- Enter in the search box searches for what was typed, not for a suggestion highlighted before that.
- The segments editor shows an error instead of loading forever when the server fails.
- A sign-in saved by a version before accounts were remembered is kept when adding or switching accounts.
- The screen no longer stays on after playback when the tab was hidden and shown at the wrong moment.
- Error messages that Jellyfin sends as plain text are shown.

## [1.7.0] - 2026-11-30

### Changed
- The video player on phones and tablets: play and skip sit in the middle of the picture, casting
  moves to the top bar, the volume slider gives way to the phone's own buttons, and the seek bar
  keeps a handle to drag. The full screen button no longer runs off small screens.
- In the official Jellyfin app, the player turns the phone to landscape and hides the system bars
  as Jellyfin's own player does, and the full screen button switches that off and on. In a mobile
  browser, full screen locks a wide video to landscape.
- A playback error can be dismissed with the new **Dismiss** button, for the times the browser
  reports an error but the video keeps playing.
- Pages no longer fetch every list again each time something is played, paused or marked on any of
  your devices. The new watched state, progress and favourites go straight onto what is shown, and
  lists such as Continue Watching are fetched again when you next open them.
- While music plays, only the music bar and the lyrics update with the position, not every poster
  on the page. Browsing is smoother on phones and TVs.
- The server status button gets sessions and tasks pushed over the live connection instead of asking
  every 15 seconds. Polling and syncing in the background yield to what you are loading.
- Typing a server address without `http://` or `https://` uses the same scheme as the page.
- Streaming quality in Settings offers the same choices as the player (3 Mbps and 720 kbps added).
- After a laptop wakes or the network comes back, the live connection (SyncPlay, remote control)
  reconnects right away instead of waiting out its backoff.
- Comparing your stats: a summary can be replaced at most twice a day, and numbers are kept in
  steps a quarter apart. This keeps anyone from working out the others' numbers by sending made-up
  ones.

### Fixed
- Signing in as someone else on the same browser no longer carries the previous person's theme,
  home layout, language and remembered audio and subtitle choices over into their account. Each
  person's are kept apart, and come back when they sign in again.
- Play time is no longer lost when two devices save it at the same moment.
- Your stats count films and episodes played faster than normal speed as watched. At 1.5× or 2× they
  added to the time watched but never to the films and episodes. A film or episode watched in several
  sittings now counts too. Those missed so far are counted once, where Jellyfin has them as watched
  and enough of them was measured.
- A request turned away by something in front of Jellyfin no longer signs you out and forgets the
  account and its PIN. The server is asked first. When it really has ended the sign-in, the account
  stays on "Who's watching?" and asks for its password.
- With the server locked, a server that doesn't answer at first shows "Try again" instead of a field
  for another address.
- Quick Connect keeps waiting through a dropped request instead of giving up.
- Removing the only song in the queue left the queue stuck; songs added next play again.
- The system's play and pause buttons (headphones, lock screen) no longer do the opposite after a
  Bluetooth reconnect.
- Retry after a playback error tries the browser's own player and stream copying again.
- A video resumed through a transcode starts on the server where it resumes.
- SyncPlay timing is no longer thrown off when the computer's clock is adjusted, and is measured
  again when the tab comes back.
- A tab closed without warning (common on phones) no longer keeps the other tabs from playing along
  in SyncPlay.
- When the SyncPlay group's creator has left, the host who can delete the group is told so, rather
  than "only the creator".
- A browser that refuses all storage no longer stops Jellyfied from starting.
- The update check no longer asks GitHub again on every page load after a failure.

### Security
- The SyncPlay picker only accepts starting rounds that were spun, so one member can't fill the
  shared store and push out other groups' state. It also reads a group with a few lookups instead
  of going through every key.
- Container images are only published after CI passes for that commit, release tags included. The
  base images are pinned by digest.
- The container warns at startup, and the docs now explain, that with the default
  `JELLYFIED_TRUSTED_PROXIES=private` a port published straight to the internet lets visitors claim
  a LAN address.
- `JELLYFIED_BASE_PATH` values with a `.` are matched exactly, and line breaks in configuration
  values can no longer break `config.js`.
- The image has nginx 1.30.7 or newer, which fixes several vulnerabilities in HTTP/2, TLS and the
  resolver. nginx's own fixes now reach the image without waiting for a new base image.

## [1.6.1] - 2026-10-22

### Changed
- Media info on a video's page no longer shows where its file is on the server, also not to
  administrators.

### Security
- The image is built with Node.js 26.12, which has the fixes from Node's October 2026 security
  releases, and building Jellyfied yourself needs Node.js 22.23.4, 24.22.1 or 26.12.1 or newer.
  The image itself has no Node.js in it.

## [1.6.0] - 2026-10-21

### Added
- A programme guide for Live TV: channels down the side, time along the top, a few hours at a time.
  A programme opens with what it is about, Watch now while it airs, and, for those allowed to
  manage Live TV, Record or Record series, with which airings to record (new ones only, any
  channel, any time), how early to start and late to end, and how many to keep. What is scheduled
  is listed under Recordings, where it can be changed or cancelled.
- SyncPlay for music: a song, album or Instant Mix played in a group plays for everyone, and
  pausing, seeking, skipping, repeat, shuffle and removing songs apply to the whole group.
- Lyrics in the music player, where the server has them (Jellyfin 10.9 or newer). Timed lyrics
  follow the song, and clicking a line jumps there.
- "Who's watching?" on the sign-in screen: everyone's picture, for the accounts signed in on this
  device (with a lock on those with a PIN) and the server's public users.
- Your stats, in the account menu: time watched and listened, films, episodes and songs played
  through, top genres and what you have rewatched, for the last 7 or 30 days, or 3, 6 or 12
  months. It counts only time actually played in Jellyfied, measured while playing and kept with
  the account for a year, not what is marked as watched. Those who choose to can see how they
  compare with the others on the server who do too ("You watched more Drama than anyone else
  here"), anonymously: the container keeps only totals and time per genre, under a hash, and
  tells each person only about themselves, once at least three take part.
- "Download all…" for a season, show, album, collection or playlist, one file after the other.
- A Segments tab in the metadata editor, for a video's intro, credits, recap, preview and
  commercial markers. They can be changed when the server has the Intro Skipper plugin.
- The SyncPlay picker keeps its suggestions and votes across restarts and updates of the
  container, on a volume (`/var/lib/jellyfied`, named `jellyfied-data` in the Compose file).

### Changed
- Buttons and badges filled with the accent colour use a slightly deeper shade of it, so their
  white text is easy to read (the default blue goes from #00a4dc to #007ea9). Accents that would
  turn muddy that way, like amber, keep their colour and get dark text. Faint text is a little
  lighter, for the same reason.
- When the container proxies Jellyfin and the server is locked, its Content-Security-Policy only
  lets API calls and media go to Jellyfied's own address.
- The SyncPlay picker's endpoints are rate-limited per address.
- The search, favorites and item pages load when first opened, which makes the first load smaller.
- Subtitles drawn over the video are looked at only when a line starts or ends, or the video is
  seeked, paused or sped up, instead of on every frame. This saves work during long playback,
  mostly on phones and in the mini player.

### Fixed
- Switches in the settings had no on/off state for screen readers until their value had loaded.
- The logo link at the top was called "Home" for screen readers and speech control while it shows
  "Jellyfied"; it is now "Jellyfied · Home".
- Going back to a page puts its rows, such as a show's seasons, where they were scrolled to
  sideways, instead of at the start.

### Removed
- The last of the code kept for the rename from Jellyplex. A browser still signed in from back
  then, as Jellyplex, has to sign in again for SyncPlay and remote control to reach it, and the
  container no longer passes on a token sent as "api_key" (from tabs left open since before 1.4)
  as "ApiKey"; reloading such a tab is enough.

## [1.5.1] - 2026-10-18

### Fixed
- In Firefox, SyncPlay could still seem to do nothing in the browser where a group was created or
  an invitation accepted. Tabs left open from before the Jellyfin 12 fix kept failing to connect,
  and Firefox then holds back the other tabs' live connections to the same site, so the server's
  "you joined" never arrived. The container now passes a token sent the old way on in the new way,
  so such tabs connect again. Joining or creating a group also waits for the live connection, and
  says so if it does not come.

## [1.5.0] - 2026-10-18

### Added
- A picker for SyncPlay groups. Members suggest films, shows and episodes and vote on each other's
  suggestions (one vote each, never for their own). A wheel, where more votes make a bigger slice,
  spins once everyone is ready, or when the group's creator spins it, and what it picks starts
  for the whole group. It opens from the SyncPlay menu or the group badge in the player.
  Suggestions and votes are kept by the container (nginx with njs), which checks every request
  with Jellyfin.
- SyncPlay groups can be invite-only. Whoever creates a group picks whether everyone on the
  server can join it or only the users they choose. Invited users are asked in a popup whether to
  join, and others don't see the group in Jellyfied. Other Jellyfin apps still list every group.
- The creator of a SyncPlay group can delete it from the SyncPlay menu. Everyone in it using
  Jellyfied leaves within a few seconds and is told why; Jellyfin then ends the empty group.
- A server status button in the top bar for administrators, next to the dashboard and account
  buttons. It shows how many streams are playing, and opens a menu with what is playing across
  the whole server, running library scans and other tasks, and whether a newer Jellyfin or
  Jellyfied release is out (looked up on GitHub at most every six hours) or the server needs a
  restart.
- Administrators can sign a user out of all their devices from Dashboard › Devices, which also
  ends their sessions. Signing yourself out this way keeps the device you are on.

### Changed
- Works with Jellyfin 12. Jellyfin 12 no longer accepts the access token as "api_key" in addresses
  (unless its legacy authorization is turned back on), which broke the live connection (SyncPlay,
  remote control) and playing video and music. Jellyfied now sends it as "ApiKey", which Jellyfin
  10.11 accepts too. A photo's neighbours stay those of its own folder on Jellyfin 12.
- The snowflake in the logo takes the accent colour chosen under Account settings.
- Dialogs are named by their title for screen readers.

### Fixed
- In a browser signed in from before the rename (as Jellyplex), creating or joining a SyncPlay
  group seemed to do nothing. Jellyfin puts such a browser's live connection in a session under the
  old name, so the app's requests under the new name made a second session that never heard about
  the group. The app now finds the name its live connection is filed under and uses it too.
- With Jellyfied open in more than one tab or window, creating or joining a SyncPlay group could
  seem to do nothing, and the group stayed in the list to join. Jellyfin counts the tabs of one
  browser as one member and tells only one of them about the group. The tabs now pass SyncPlay's
  messages on to each other, so every tab shows the group, and the tab where SyncPlay was last
  used is the one that plays along.
- On iPhone and iPad, signing in left the app zoomed in, so it had to be pinched back out. Tapping
  a text field with text under 16px makes iOS zoom in; on touch screens text fields now use 16px.

## [1.4.0] - 2026-10-16

### Added
- In the full-screen player, the title, show name, season and episode at the top are links:
  they open that film, show, season or episode page, and the video carries on in the mini player.

### Fixed
- Some HEVC videos stopped after the first few seconds in Firefox and kept buffering, while the
  whole video was downloaded in the background. These are files whose video the server copies
  into the stream as it is, encoded with "open GOP" (common for x265 releases), which Firefox
  can't play past the first part of. The player now notices this and has the server encode the
  video instead, from the same position.

## [1.3.1] - 2026-10-12

### Changed
- The descriptions of the project no longer compare it to other products.

### Removed
- Everything that still went by the project's former name: the old names of the environment
  variables are no longer read, and what a browser or the account stored under the old name
  is no longer carried over. Only the `JELLYFIED_` names work.

## [1.3.0] - 2026-10-12

### Changed
- The project has a new name, Jellyfied, and a logo of its own: a snowflake, in place of the
  Jellyfin logo. The repository is `CharlieGolfX/jellyfied`, the image
  `ghcr.io/charliegolfx/jellyfied`, and the environment variables start with `JELLYFIED_`.
- The screenshots in the README are retaken with the new name and logo, from a library of freely
  licensed and public-domain films instead of commercial ones.
- The "Jellyfin blue", "Jellyfin purple" and "Jellyfin dark" colours under Account settings are
  now named after Jellyfied. The colours are the same.
- Jellyfied is now licensed under the GNU General Public License, version 3 or later (it was
  version 2). Two of the libraries it ships with, hls.js and a part of the subtitle engine, can
  be combined with version 3 but not with version 2.

### Added
- `licenses.txt`, with the copyright notices and licences of everything Jellyfied ships with,
  linked from the login screen and the account menu.

## [1.2.0] - 2026-10-12

### Added
- VobSub (DVD) subtitles are drawn in the browser instead of being burned in by the server, so
  they no longer force a transcode and can be shifted with the subtitle delay. They are read out
  of the video file, which works for Matroska files whose index covers the subtitle track; the
  server still burns them in for other files.
- "Keep the styling of styled subtitles" under Account settings → Subtitle appearance. Switched
  off, ASS/SSA subtitles are shown as plain text in the size and colour you chose.
- Styled and image subtitles are shown in picture-in-picture and over AirPlay: while the picture
  is there, the server burns them into the video (Safari's picture-in-picture shows styled
  subtitles as plain text instead). Over AirPlay this goes for plain text subtitles too.
- A show or season sent to a Chromecast continues at the next episode to watch, from where it was
  left, instead of starting at the first episode.

- Spanish (Spain) and Norwegian Bokmål. The language follows the browser, or is chosen under
  Account settings → Language. A browser set to another kind of Spanish gets the Spanish text, and
  one set to plain Norwegian gets Bokmål.

### Changed
- Dates, numbers, file sizes and durations are written the way the chosen language writes them,
  not the way the browser's language does.
- Safari plays transcodes with its own HLS player, so hls.js (about 575 kB) is no longer fetched
  there. hls.js still takes over when an audio delay is set, which Safari's player can't apply,
  and when Safari's player fails on a stream.

### Fixed
- Plugins the server reports as "Superseded" are shown with a grey status, as the misspelt
  "Superceded" of older servers already was.
- Styled subtitles that can't be drawn in a browser are shown as plain text. They used to be
  burned into the video by the server, despite what the fallback was meant to do.

## [1.1.0] - 2026-10-12

### Added
- Chromecast: "Chromecast…" in the "Play on" menu, and a cast button in the player that moves the
  video you are watching to the TV. Works in Chrome, Edge and other Chromium browsers.
- AirPlay: an AirPlay button in the player in Safari.
- Styled subtitles (ASS/SSA) are drawn in the browser, with their fonts, colours, positions and
  effects, instead of being flattened to plain text.
- PGS image subtitles are drawn in the browser instead of being burned in by the server, so they
  no longer force a transcode and can be shifted with the subtitle delay.
- Transcodes use AV1 or HEVC when the browser decodes them and the server is allowed to encode
  them, and keep 5.1 sound when the sound output has the channels for it.
- Dolby Vision files with an HDR10, HLG or SDR fallback play directly instead of being transcoded.
- Touch controls in the player: tap to show or hide the controls, double-tap left or right to
  skip, double-tap the middle for full screen, swipe sideways to seek.
- Skip lengths can be chosen under Account settings (5 to 90 seconds, back and forward
  separately).
- `?` in the player lists the keyboard shortcuts; the list is also in the settings menu.
- The screen stays on while a video is playing, also in the mini player.

- Pages update on their own when the library changes or when something is watched, favourited or
  paused on another device.
- Library filters for year, age rating, resolution, tag and studio, and a list view next to the
  poster grid. Genre, year, rating, tag and studio take several values at once.
- An A–Z bar in libraries sorted by title. A letter moves the list there and keeps the rest of
  the library above and below it. Sorting, filters and the bar stay at the top while scrolling,
  and a filter chosen at a letter keeps the place in the alphabet.
- Large libraries stay light: only the rows near the screen are kept in the page.
- Posters are requested in the size the screen needs (smaller on phones, sharper on dense
  screens) and show a blurred preview while they load.
- Marking something watched or as a favourite shows at once, without waiting for the server.
- An item's page is fetched while the pointer rests on its card, so it opens without a wait.
- Going back returns to the same place in a list.
- Changing the poster size keeps your place in a list.
- Turning the mouse wheel over the volume control changes the volume, in the video player and
  the music bar.
- Long rows of search results and long track lists are put in the page as they are scrolled,
  not all at once.
- hls.js (about 575 kB) is fetched when a stream needs it, not with the player: files that play
  directly never load it.
- Selecting several items to mark them watched or unwatched, add them to a playlist or
  collection, or delete them. Shift-click selects everything in between.
- The home page has a featured title at the top, and "Customise home" to reorder (by dragging or
  with buttons) or hide its rows.
- Browser tabs and history entries are named after the page.
- Several accounts can be signed in on one device and switched between without a password. An
  account can be given a PIN that is asked for before switching to it on that device; its
  sign-in is stored encrypted with the PIN while another account is in use. On https and
  localhost the browser's own cryptography does this (PBKDF2 and AES-GCM), which makes guessing a
  PIN far slower; a PIN set earlier is moved over the next time it is entered.
- Server dashboard: Backups (create, list, restore), parental controls in the user editor
  (highest rating, unrated items, tags, access schedule), Branding, Metadata (date added, NFO
  files, chapter images, trickplay) and plugin repositories.
- The server's login disclaimer is shown on the sign-in screen.
- Preferences (colours, subtitle appearance, skip lengths, time display, home layout, remembered
  tracks) are saved with the Jellyfin account and follow you to other browsers.
- Live TV: channels with what is on, programmes airing now, and recordings.
- Photo slideshow.

- `JELLYFIED_BASE_PATH` serves Jellyfied under a path such as `/jellyfied`.

### Changed
- Menus follow their button while the page scrolls instead of closing.
- The container's nginx no longer runs as root, and is based on nginx 1.30. The default port is
  still 80; set `JELLYFIED_PORT=8080` on runtimes that do not let an unprivileged process use it.
- The container's Content-Security-Policy now allows WebAssembly (for styled subtitles) and
  scripts from `www.gstatic.com` (Google's Cast software, loaded only when Chromecast is picked),
  and no longer allows inline styles.
- Build assets are compressed once at build time instead of on every request.

### Fixed
- Going from letter to letter in a library could leave the page on placeholders for a long time,
  mostly in Firefox: posters of lists that had already been left kept loading and held up the
  request for the new list. Images now stop loading when they leave the page, data is fetched
  ahead of artwork, and the titles above a letter load when you scroll up to them (or press
  "Earlier titles") instead of straight away.
- "Display language (server UI)" in the dashboard's General settings listed every language the
  server knows of. It now lists the languages the server's text has actually been translated to.
- Behind a reverse proxy or tunnel, Jellyfin was told the proxy's address instead of the
  visitor's, so the dashboard and activity log showed the same address for everyone. The
  container now works out the visitor's address from `X-Forwarded-For` and passes that on.
  `JELLYFIED_TRUSTED_PROXIES` chooses which proxies are believed (default: private addresses).
- The device list in the server dashboard shows when each device was last active, and sorts by it.
- Files without a date no longer show "Jan 1, 1970" in the library list.

### Development
- Translations: all interface text (about 1,200 texts) is in one file per language under
  `src/i18n/locales/`, with typed keys, placeholders, plural forms and a language setting.
  Only English exists so far.
- The player's top bar and control bar are components of their own.
- Text keys that were made from the English sentence have short names that say what they are
  for (`admin.playback.vaapi`, not `admin.playback.videoAccelerationApiVaApi`).
- Lint is free of warnings, with every rule an error; Prettier formats the code.
- Unit tests for the WebSocket client, SyncPlay, signing in and out, and what "Play" does; browser
  tests for search, settings, the dashboard and the metadata editor; all browser tests also run in
  Firefox and WebKit. Coverage is reported in CI.
- The container is tested in CI against a stand-in server (proxy, WebSocket, base path) and
  scanned for known vulnerabilities. Images carry provenance and a bill of materials.
- Actions are pinned to commits, Dependabot keeps dependencies current, and a version tag creates
  the GitHub release from the changelog.
- API types can be generated from the server's OpenAPI document and are checked against the
  hand-written ones.
- The library page, remote control, metadata editor and parts of the video player are split into
  smaller files.

## [1.0.0] - 2026-10-11

First public version: library browsing, the video and music players, SyncPlay, playing on
other devices, the metadata editor and the server dashboard. See the
[feature list](docs/features.md) for everything.

### Added
- Prebuilt container images on GitHub Container Registry (`ghcr.io/charliegolfx/jellyfied`) for
  amd64 and arm64: `latest` and version tags for releases, `edge` for the main branch.
- The version is shown in the account menu and on the login screen.
- A page that runs into an error no longer blanks the whole app: the page shows a message with
  "Try again" and "Reload", and the sidebar, search and players keep working. The same goes for the
  video player, which is stopped without taking the page you are browsing with it. After an update,
  a page that belongs to the old version asks for a reload instead of failing.

### Development
- Unit tests (Vitest), browser tests (Playwright) and linting (oxlint), run by `npm run check`
  and `npm run test:e2e`, and on every push and pull request by GitHub Actions.
- The video player is split into smaller parts under `src/player/video/`.

[Unreleased]: https://github.com/CharlieGolfX/jellyfied/compare/v1.9.0...HEAD
[1.9.0]: https://github.com/CharlieGolfX/jellyfied/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/CharlieGolfX/jellyfied/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/CharlieGolfX/jellyfied/compare/v1.6.1...v1.7.0
[1.6.1]: https://github.com/CharlieGolfX/jellyfied/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/CharlieGolfX/jellyfied/compare/v1.5.1...v1.6.0
[1.5.1]: https://github.com/CharlieGolfX/jellyfied/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/CharlieGolfX/jellyfied/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/CharlieGolfX/jellyfied/compare/v1.3.1...v1.4.0
[1.3.1]: https://github.com/CharlieGolfX/jellyfied/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/CharlieGolfX/jellyfied/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/CharlieGolfX/jellyfied/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/CharlieGolfX/jellyfied/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/CharlieGolfX/jellyfied/releases/tag/v1.0.0
