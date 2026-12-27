# Compatibility and limitations

- Jellyfin 10.11 and 12 are supported; the automated tests run against 10.11. Jellyfin 10.9 and 10.10
  are expected to work, with a few features unavailable: storage statistics need 10.11 and Skip
  Intro needs 10.10 or newer. Seek-bar previews only appear for videos with trickplay images.
- Preferring the original language, for audio or subtitles, needs Jellyfin 12 or newer, and only
  works for films and shows whose metadata has it (refresh the metadata of those added before the
  server was updated). For subtitles Jellyfied picks the track itself, as Jellyfin only knows this
  choice for audio: other Jellyfin apps then find no subtitles in the preferred language. A video
  that was played before keeps the tracks it had while remembering selections is on.
- Server-side plugins work as usual. Plugins that modify the Jellyfin web UI have no effect in
  Jellyfied, and plugin settings pages open in the Jellyfin web UI.
- Live TV covers watching channels, the programme guide, recordings, and scheduling, changing and
  cancelling recordings of a programme or a series. A single programme's recording uses the
  server's default padding; for a series, padding, which airings and how many to keep can be
  chosen. Recording only on some days of the week is left to the Jellyfin web UI.
- IPTV needs the container, which keeps the sources (in `/var/lib/jellyfied`) and fetches their
  channel lists and guides. Only people who may use Live TV see it. Whether a channel works is up to
  its broadcaster: some are off the air, only for some countries, or protected (DRM). Straight from
  the broadcaster, a browser also can't play channels that forbid other websites (CORS), that want a
  certain Referer or User-Agent, or that come over http while Jellyfied is on https; *Stream through
  the server* gets around those. MPEG-DASH and Flash channels are left out of the list. Lists are
  read again after an hour and guides after three. There is no recording, casting or mini player.
- Library health checks what the server lists for each item. It doesn't look for missing chapter
  images or media segments, which the server only gives one item at a time, and it can't tell
  why a file couldn't be read: the server's log has that.
- Media segments can only be edited with the Intro Skipper plugin, whose segment editor API
  Jellyfied uses (Jellyfin itself only lists them). Without it the Segments tab is read-only.
- "Download all" starts one download per file, since a browser can't build one archive without
  holding all of it in memory. Browsers ask once whether the site may download several files.
- Your stats only count what Jellyfied's own players play, measured while playing and saved with
  the account for the last twelve months (in Jellyfin's display preferences for the client
  "jellyfied"). Playing in other Jellyfin apps, and marking something as watched, adds nothing.
  Jellyfin itself keeps no such record; the Playback Reporting plugin does, for all apps, but only
  administrators can read it.
- Leaving libraries out of users' stats needs the container too, which keeps the administrators'
  choice for everyone (`/var/lib/jellyfied`). It applies to films, episodes and other videos;
  music time is only kept per day, not per song, so music libraries always count.
- Comparing your stats with others needs the container, like the SyncPlay picker. Those who take
  part share totals and time per genre for each period, never titles, with the container, which
  keeps them under a one-way hash of the user id and only ever tells each person about
  themselves. Nothing is compared until at least three people take part
  (`JELLYFIED_STATS_MIN_USERS`), and someone who hasn't been around for a week is left out.
- Every account signed in on a device can be switched to from that device without a password,
  like in other apps with an account switcher, unless it has a PIN. With a PIN, the account's
  sign-in is stored encrypted while someone else uses the browser. Two limits: the account that
  is in use at the moment is not protected by its PIN, and a short PIN can be found by a program
  that tries every combination against the stored data (each try is slowed down, most of all on
  https and localhost, where the browser's own cryptography is used; every extra digit makes it
  ten times as long). On a shared device with people you don't trust, sign out
  instead. Signing in with the password again removes the PIN, and an account whose PIN is
  forgotten can only be removed from the device, not signed out on the server from there.
- The login disclaimer is shown as plain text; HTML in it is not rendered.
- "Play on another device" works with apps that are signed in to your Jellyfin server and accept
  remote control.
- Chromecast uses Jellyfin's own receiver app, which fetches the media from your server itself.
  The Chromecast therefore has to be able to open the address you use for Jellyfied: it does not
  work when you browse on `localhost`, and a server behind HTTPS needs a certificate the Chromecast
  trusts. The Cast software is loaded from Google (`www.gstatic.com`) the first time you pick
  Chromecast, and not before. A show or season continues at the next episode to watch, as it
  does in the browser; albums and playlists start from their beginning.
- AirPlay shows the video and plays its sound on the other device. It only carries the picture,
  so while it is in use the server burns the subtitles into the video, which means a transcode.
  The address you use for Jellyfied has to be reachable from the AirPlay device.
- HEVC and AV1 transcoding has to be switched on in the server: *Dashboard → Playback →
  Transcoding → Allow encoding in HEVC format / AV1 format*. Without it the server transcodes to
  H.264 as before. Files that are already HEVC or AV1 are passed through either way.
- SyncPlay covers video and music. Music played while in a group plays for everyone, in the music
  player, and repeat, shuffle and removing songs change the group's queue. Shuffling there is a
  mode of the group (on or off) rather than a one-off reshuffle of what is coming up.
- Invite-only SyncPlay groups are a Jellyfied feature: Jellyfin itself lists every group for
  everyone. Jellyfied keeps who is invited in the group's name, in characters that take up no
  space, and hides the group from other Jellyfied users; other Jellyfin apps still show it, under
  its plain name, to anyone. Invitations are noticed within about 15 seconds.
- The SyncPlay picker is Jellyfied's too. Its state lives in the container, on its data volume
  (`/var/lib/jellyfied`), so it outlasts restarts and updates; groups' picks are forgotten a day
  after they were last touched. It only works with the server the container proxies
  (`JELLYFIN_URL`), since that is the server it checks callers against. Members using other
  Jellyfin apps can't suggest, vote or say they're ready, so with them in the group the creator
  spins the wheel by hand. A show that wins starts where the member starting it left off.
- Jellyfin has no way to end a SyncPlay group for everyone, so deleting one goes through the
  picker's state too (and needs the container): Jellyfied members leave within a few seconds, and
  the group ends once nobody is left. Members on other Jellyfin apps stay in it until they leave.
- Subtitle appearance applies to plain text subtitles. Styled (ASS/SSA) subtitles keep the look
  their author gave them unless you switch that off under Account settings, and PGS and VobSub
  subtitles are pictures.
- Styled (ASS/SSA) subtitles are drawn by libass compiled to WebAssembly. The image ships two
  builds of it (about 2 MB each, 0.9 MB compressed), but a browser only fetches one, the faster
  one when it supports SIMD, and only once a styled subtitle track is turned on.
- VobSub (DVD) subtitles are read out of the video file itself, because the server has no way to
  hand them out. That works for Matroska (MKV) files whose index covers the subtitle track, which
  MKVToolNix and ffmpeg write. For other files, and for VobSub in a file of its own (.idx/.sub),
  the server burns them into the video as before and they can't be shifted.
- A picture-in-picture window only shows the picture. While it is open, the server burns image
  subtitles into the video, and in Chromium browsers styled subtitles too; Safari shows styled
  subtitles as plain text there. This restarts the stream when the window opens and closes.
- Audio delay can only make the sound later, not earlier: a browser can't play sound ahead of the
  picture. It is not available in Safari on iPhone and iPad.
- Streaming quality, poster size, grid or list view and volume are stored per browser. The other
  preferences are saved with your Jellyfin account, where only Jellyfied reads them.
- SyncPlay and remote control use a WebSocket connection. If you put another reverse proxy in front
  of Jellyfied, make sure it forwards WebSocket upgrades.
- Which formats play directly depends on the browser. Jellyfied tells the server exactly what the
  current browser can decode, and the server transcodes everything else.
