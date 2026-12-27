# Features

Everything Jellyfied does, in detail. The [README](../README.md#features) has the short version, and
[compatibility and limitations](compatibility.md) what some of these need and can't do.

- [Home and getting around](#home-and-getting-around)
- [Libraries](#libraries)
- [Titles, playlists and collections](#titles-playlists-and-collections)
- [Live TV and IPTV](#live-tv-and-iptv)
- [Video player](#video-player)
- [Player controls](#player-controls)
- [Subtitles and sound](#subtitles-and-sound)
- [Music](#music)
- [Watching together and on other devices](#watching-together-and-on-other-devices)
- [Downloads](#downloads)
- [Server dashboard (administrators)](#server-dashboard-administrators)
- [Account](#account)

## Home and getting around

- Top bar with global search (type `/` to focus) and live results, collapsible library sidebar, account menu.
- Notifications: a bell in the top bar lists new episodes of your favorite shows and new albums by
  your favorite artists, with a count of what is new since you last looked.
- Calendar (in the sidebar): the episodes that air in the next four weeks, by day, with a play
  button for those already in the library, and a Missing tab listing the episodes that have aired
  but aren't in the library, by show and season (specials on request). It lists your favorite
  shows, or all shows. Jellyfin only knows about episodes it doesn't have when its TV metadata
  provider adds them to the library, so on some servers both lists stay empty.
- Home: a featured title at the top, Continue Watching (in-progress plus next-up episodes merged
  into one row), Continue Listening, and Recently Added per library. "Customise home" at the
  bottom of the page reorders (drag, or the arrow buttons) or hides the rows and the featured title.
- Drag libraries in the sidebar to reorder them. The order is saved to your Jellyfin account, so it
  also applies to the home page and other Jellyfin apps.
- Arrow keys, a TV remote's D-pad or a gamepad move between the things on screen, and Enter opens
  them: on by itself on TVs, in the Jellyfin Android app and with a gamepad (see
  [keyboard shortcuts](keyboard-shortcuts.md)).
- Adjustable poster size on every page (top-bar zoom button, or the slider in library views). The
  setting applies to every row and grid and is remembered.
- Pages update on their own: new media after a library scan, and watched state, favorites and
  resume positions changed on your other devices, appear without a reload.

## Libraries

- Libraries with tabs: Recommended / Library / Collections / Categories for movies and TV,
  Albums / Artists / Genres for music, and folder browsing for home videos, photos, books and mixed libraries.
  Sorting, infinite scroll, and filters for watched state, favorites, genre, year, age rating,
  resolution (4K / HD / SD), tag and studio. Genre, year, rating, tag and studio take several
  values at once (any of them matches).
- An A–Z bar in libraries sorted by title: a letter moves the list there, with the rest of the
  library still above and below it (the titles before it load when you scroll up). Sorting,
  filters and the A–Z bar stay at the top of the page while you scroll. A list view as a denser
  alternative to the poster grid.
- Built for large libraries: only the rows near the screen are kept in the page, posters are
  requested in the size the screen needs and show a blurred preview until they arrive, an
  item's page is fetched while the pointer rests on its card, and going back, or changing the
  poster size, returns to where you were in a list.
- Select several items (the tick on a card or row; shift-click for everything in between) to mark
  them watched or unwatched, add them to a playlist or collection, or delete them in one go.
- Shuffle button on folder-based libraries and folder pages. It plays everything below the folder,
  including subfolders.
- Photo slideshow, from a photo folder or from any photo (`Space` starts and pauses it).

## Titles, playlists and collections

- Detail pages for movies, shows, seasons, episodes, albums, artists, playlists, collections, people,
  genres and studios. Backdrop hero, ratings, cast & crew, extras, trailers, "More Like This", and
  version/audio/subtitle pickers.
- Unwatched corner badges, progress bars, watched toggles and favorites everywhere.
- Play later: put films, shows and episodes aside (their menu, or the bookmark button on their page)
  and find them in a Play later row on the home page. What has been watched leaves the list by itself.
- "Remove from Continue Watching" in the menu of anything you have started, to clear its resume
  position.
- Add movies, shows and videos to a collection (new or existing) from their menu, and remove them
  again on the collection's page. Needs administrator rights or the collection-management permission.
- Playlists: "Add to playlist" in the menu of songs, albums, artists, movies, shows and episodes
  (to a new or an existing playlist). On a playlist's page, drag entries into another order, remove
  them, rename the playlist, or make it visible to all users.

## Live TV and IPTV

- Live TV: the channels with what is on, a programme guide, what is airing now, and your
  recordings. Record a programme or every airing of a series from the guide, and see and cancel
  what is scheduled (needs the Live TV management permission).
- IPTV: channels from channel lists (M3U) that administrators add in the dashboard, all in one
  searchable list, with the programme guide (XMLTV) when there is one. They play straight from the
  broadcaster, or through the server for channels that are blocked or don't play directly.

## Video player

- Video player that plays files directly when the browser supports them and lets the server
  transcode when it doesn't, switching over automatically if direct play fails. Transcodes use
  AV1 or HEVC where the browser decodes them and the server is allowed to encode them, and H.264
  otherwise, with 5.1 sound when the output has the channels for it.
- HDR and Dolby Vision files with an HDR10, HLG or SDR fallback play directly on screens that can
  show them.
- Audio track, subtitle, quality and playback speed (0.5×–2×) switching. Text subtitles
  (SRT/ASS/VTT, embedded or sidecar) and image subtitles (PGS/VobSub) are both supported.
- Resume, chapter markers and a chapter list to jump from, thumbnail previews on the seek bar
  (when the server has generated trickplay images), Skip Intro / Credits (when the server has
  media segments), Up Next with auto-play (honours the user's preference), keyboard shortcuts.
- Remembers the audio and subtitle track you pick for a show and uses it for the following
  episodes, matching by language and title, so it also works when episodes number their tracks
  differently. Follows the "Remember audio/subtitle selections" account settings.
- Playback progress and watched state are synced with Jellyfin, so you can continue on any other
  Jellyfin app.
- Aspect ratio and zoom: fit, fill (crop) or stretch the picture, force 16:9, 4:3, 21:9 or
  2.39:1, and zoom in up to 200%.

## Player controls

- Touch controls: tap to show or hide the controls, double-tap the left or right side to skip,
  double-tap the middle for full screen, and swipe sideways to seek.
- Skip lengths of your choice (5 to 90 seconds, separately for back and forward), and a list of
  the keyboard shortcuts on `?`.
- "Ends at" clock in the player controls, showing when the video will finish at the current
  playback speed.
- Sleep timer: pause after 15 to 120 minutes, or stop at the end of the current video.
- Mini player: press Back (or `Esc`) in the player and the video keeps playing in a small window,
  so you can browse and read media info while streaming. Click it to expand, or use its controls to
  pause or stop. Starting music pauses the video.
- Picture-in-picture, from the player or the mini player, plus OS media controls (media keys,
  lock screen) for video.
- Playback info overlay ("stats for nerds"): play method, why the server is transcoding and what
  the transcoder is doing, source and player resolution, codecs, buffer and dropped frames.

## Subtitles and sound

- Styled subtitles (ASS/SSA) are drawn in the browser with their own fonts, colours, positions
  and effects, and PGS and VobSub (DVD) image subtitles are drawn in the browser too, so none of
  them makes the server re-encode the video.
- Find subtitles: search the server's subtitle providers (such as the OpenSubtitles plugin) for a
  film or episode, from its menu or the player's subtitle menu, and download one. In the player it is
  switched on as soon as the server has added it. Needs the subtitle-management permission.
- Subtitle delay (earlier or later in 0.1 s steps) for every subtitle the browser draws, and
  subtitle appearance (size, colour, background, edge) for plain text subtitles. A switch under
  Account settings shows styled subtitles as plain text too, in the size and colour you chose.
- Audio delay, to hold the sound back by up to 3 seconds when it is ahead of the picture. Both
  delays have a slider and step buttons in the player menus, as well as keyboard shortcuts.

## Music

- Persistent music player bar with queue, shuffle, repeat, OS media keys and lyrics (timed ones
  follow the song, and a line can be clicked to jump there; Jellyfin 10.9 or newer).
- Instant Mix: start a queue of similar music from any song, album, artist, genre or playlist.
- Volume normalization: loud songs are turned down to the level of the rest, per song or per album,
  from the loudness Jellyfin measures (10.9 or newer, with the library's LUFS scan on).

## Watching together and on other devices

- SyncPlay: create or join a group from the top bar and watch, or listen, together. Play, pause,
  seek and moving on to the next episode or song apply to everyone, and playback is kept in step across devices.
  A group can be open to everyone on the server or for the people you pick, who are asked in a
  popup whether to join. Its creator can delete it, which makes everyone in it leave.
- SyncPlay picker: in a group, everyone can suggest films, shows and episodes (from the picker's
  search or an item's menu) and give one vote to each of the others' suggestions. The suggestions
  make up a wheel where more votes mean a bigger slice. When everyone has said they're ready, or
  when the group's creator decides not to wait, the wheel spins on every member's screen and what
  it lands on starts for the whole group.
- Play on another device: pick any Jellyfin app that supports remote control (TV apps, another
  browser tab, …) from the top bar, and what you play is sent there, with a remote-control bar for
  pause, seek, volume and stop. Jellyfied tabs can be controlled the same way from other apps.
- Chromecast (Chrome, Edge and other Chromium browsers): pick "Chromecast…" in the same menu, or
  the cast button in the player to move the video you are watching to the TV.
- AirPlay (Safari): the AirPlay button in the player sends the video to an Apple TV or another
  AirPlay device.

## Downloads

- Download a single file, or everything in a season, show, album, collection or playlist (one file
  after the other) from the item's menu, where the server allows downloads.

## Server dashboard (administrators)

- Dashboard: active streams with transcode details and remote pause/stop/message, active devices,
  library counts, storage, running tasks, recent activity, scan/restart/shutdown.
- General settings, Users (create, delete, permissions, library access, passwords, and parental
  controls: highest allowed rating, unrated items, allowed and blocked tags, access schedule),
  Libraries (add with a server-side folder browser, rename, add/remove folders, scan, refresh metadata, remove),
  Transcoding (hardware acceleration, encoder settings, throttling, resume thresholds),
  Metadata (date added, NFO files, chapter images, trickplay), Networking, Branding (login
  disclaimer, and custom CSS and splash screen for Jellyfin's own web interface), Scheduled Tasks,
  Activity log, Devices, Plugins (installed, catalog and repositories, with a Configure link that
  opens the plugin's settings page in the Jellyfin web UI), Backups (create, list, restore),
  API keys and a Log viewer.
- Library health: checks the video libraries, when you ask, for files the server couldn't read
  (no duration), titles that are in the library more than once (the same TMDB, IMDb or TVDB ID, or
  the same episode number in a season), films and shows that aren't identified or have no poster,
  backdrop or overview, and videos without trickplay images in libraries that make them. Open an
  item from the list, or refresh it (for trickplay: make its images again) right there.
- Metadata editor ("Edit metadata" in an item's menu): titles, overview, dates, ratings, genres,
  tags, studios and external IDs; upload, delete or find artwork online; and Identify to match an
  item against the server's metadata providers again. For videos, a Segments tab lists the
  intro, credits, recap, preview and commercial markers the player offers to skip, and edits them
  when the server has the Intro Skipper plugin.

## Account

- Quick Connect sign-in and authorization, profile picture, password, preferred audio and subtitle
  languages (each a specific language or the original one) and other playback preferences, streaming quality per device, time display (24-hour by default, or 12-hour),
  subtitle appearance and interface colours (accent colour, from presets or any colour you pick,
  and background tone).
- Several accounts on one device: "Add another account" in the account menu keeps the current one
  signed in, and you switch between them from the same menu or the sign-in screen without typing
  a password again. The sign-in screen asks "Who's watching?" with everyone's picture: the
  accounts signed in on the device and the server's public users. An account can be given a PIN
  (Account settings) that is asked for before anyone switches to it on that device, and shows a
  lock there; while another account is in use, its sign-in is stored encrypted with that PIN.
- Your stats (account menu): time watched and listened, films, episodes and songs played through,
  your top genres and what you have rewatched, for the last 7 or 30 days, 3, 6 or 12 months. Only
  time actually played in Jellyfied counts (in any browser, saved with your account for a year);
  marking something as watched doesn't. Choose to compare with the others on the server who do
  the same, anonymously ("You watched more Drama than anyone else here"); nobody sees anyone
  else's numbers, names or titles. Administrators can leave libraries out of everyone's stats (a
  switch on each library under Server dashboard → Libraries).
- Year in review: in December and January, each user's year in films, shows and genres, ending with
  a poster to share. Administrators can try it at any time under Server dashboard → Debug.
- Your preferences follow your account: colours, subtitle appearance, skip lengths, time display,
  the home page layout, Play later, which notifications were read and the tracks remembered per show are the same in every browser you sign
  in to. This can be switched off under Account settings.
