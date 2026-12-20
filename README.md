# Jellyfied

> [!NOTE]
> **This project is built entirely by AI.** All of the code, tests and documentation were written
> by an AI coding assistant, directed by the maintainer.
> No part of it was written by hand. Keep that in mind when you decide whether to run it, and
> please report anything that looks wrong.

A web frontend for an existing [Jellyfin](https://jellyfin.org) server, with a streaming-service style
layout and a full server dashboard for administrators. It runs as a
small nginx container. Your Jellyfin server is not modified: Jellyfied is just another client.

![Home page with the featured title and Continue Watching](docs/screenshots/home.jpg)

## Contents

- [Screenshots](#screenshots)
- [Features](#features)
- [Installation](#installation)
  - [Prebuilt image](#prebuilt-image)
  - [Docker Compose](#docker-compose)
  - [Building with Docker, without Compose](#building-with-docker-without-compose)
  - [Static hosting without Docker](#static-hosting-without-docker)
- [Documentation](#documentation)
- [Credits](#credits)
- [License](#license)

## Screenshots

| Player | Library, Recommended tab |
| --- | --- |
| ![Video player with its controls and the settings menu](docs/screenshots/player.jpg) | ![Movies library, Recommended tab](docs/screenshots/movies-recommended.jpg) |

| Library grid | Library list, with items selected |
| --- | --- |
| ![Movies library grid with sorting, filters and the A–Z bar](docs/screenshots/movies-library.jpg) | ![Movies library as a list, with three items selected and the bulk actions](docs/screenshots/library-list.jpg) |

| Movie details | Show details |
| --- | --- |
| ![Movie detail page with cast and media info](docs/screenshots/movie-details.jpg) | ![Show detail page with seasons](docs/screenshots/show-details.jpg) |

| SyncPlay picker | Mini player |
| --- | --- |
| ![The SyncPlay picker: four suggestions with votes, on a wheel where more votes make a bigger slice](docs/screenshots/syncplay-picker.jpg) | ![A film playing on in the mini player while its detail page is open](docs/screenshots/mini-player.jpg) |

| Server status (administrators) | Account settings |
| --- | --- |
| ![The server status menu with what is playing, server activity and updates](docs/screenshots/server-status.jpg) | ![Account and playback settings](docs/screenshots/account-settings.png) |

The library in these pictures is made up of freely licensed and public-domain titles: the Blender
Studio open movies (Tears of Steel, Sintel, Big Buck Bunny, Cosmos Laundromat and others,
CC BY), Sita Sings the Blues (CC0), Pioneer One (CC BY-NC-SA) and silent films from before 1929.
The posters and descriptions are what the Jellyfin server fetched for them from
[TMDB](https://www.themoviedb.org); they belong to their owners.

## Features

The main points; [docs/features.md](docs/features.md) describes everything in detail.

**Browsing**
- Home page with a featured title, Continue Watching and recently added media, in the order you like.
- Movies, shows, music, photos, books and mixed libraries, with search, sorting, filters and an A–Z
  bar. Stays fast in large libraries.
- Playlists, collections, favorites and a Play later list, and bulk actions on several items.
- Live TV with a programme guide and recordings, and IPTV from channel lists (M3U).
- Works with mouse, touch, keyboard, TV remote or gamepad.

**Playback**
- Plays files directly when the browser can, HDR included, and has the server transcode when it can't.
- Styled (ASS) and image (PGS, VobSub) subtitles drawn in the browser, with subtitle search,
  delay and appearance settings.
- Skip intro and credits, chapters, seek previews, Up Next, picture-in-picture and a mini player.
- SyncPlay to watch or listen together, with a picker where the group votes on what to watch.
- Chromecast, AirPlay, and remote control of other Jellyfin apps.
- Music player with queue, lyrics, Instant Mix and volume normalization.

**Server dashboard (administrators)**
- Active streams, users and permissions, libraries, transcoding, scheduled tasks, plugins, backups,
  logs and the other server settings.
- Metadata editor with artwork search and Identify.

**Account**
- Quick Connect, and several accounts per device with optional PINs.
- Preferences, such as colours and subtitle appearance, that follow you to every browser.
- Your own watch statistics and a year in review.

## Installation

Jellyfied needs a running Jellyfin server (10.9 or newer, 10.11 or 12 recommended) and Docker. You can
run the [prebuilt image](#prebuilt-image) or build the container from source with
[Docker Compose](#docker-compose).

### Prebuilt image

Images for amd64 and arm64 are published to the GitHub Container Registry:

```bash
docker run -d --name jellyfied -p 8080:80 \
  -e JELLYFIN_URL=http://192.168.1.10:8096 \
  --restart unless-stopped ghcr.io/charliegolfx/jellyfied:latest
```

Set `JELLYFIN_URL` to your Jellyfin server as reachable from inside the container (see the table
under [Docker Compose](#docker-compose)), then open `http://localhost:8080`.

| Tag      | Contents |
| -------- | -------- |
| `latest` | The newest release. |
| `1.2.3`, `1.2`, `1` | A specific release, or the newest one within that version line. |
| `edge`   | The current `main` branch. |

To update, pull the image again and recreate the container. What changed in each release is in
the [changelog](CHANGELOG.md).

### Docker Compose

This builds the container from source.

1. Clone the repository:

   ```bash
   git clone https://github.com/CharlieGolfX/jellyfied.git
   cd jellyfied
   ```

2. Tell Jellyfied where your Jellyfin server is. The default is a Jellyfin server on the Docker
   host, port 8096; if that is your setup, skip this step. Otherwise create a `.env` file from the
   example and set `JELLYFIN_URL` in it, to the address as reachable from inside the Jellyfied
   container:

   ```bash
   cp .env.example .env
   ```

   | Where Jellyfin runs                    | `JELLYFIN_URL`                                                         |
   | -------------------------------------- | ---------------------------------------------------------------------- |
   | Same Docker network / compose project  | `http://jellyfin:8096`                                                 |
   | On the Docker host                     | `http://host.docker.internal:8096`                                     |
   | Another machine                        | `http://192.168.1.10:8096`                                             |
   | Behind a base URL                      | `http://jellyfin:8096/jellyfin`                                        |

3. Build and start the container:

   ```bash
   docker compose up -d --build
   ```

4. Open `http://localhost:8080` and sign in with your Jellyfin account.

The port and the other settings are described in [docs/configuration.md](docs/configuration.md).

To update later, pull the latest changes and rebuild:

```bash
git pull
docker compose up -d --build
```

### Building with Docker, without Compose

```bash
git clone https://github.com/CharlieGolfX/jellyfied.git
cd jellyfied
docker build -t jellyfied .
docker run -d --name jellyfied -p 8080:80 \
  -e JELLYFIN_URL=http://192.168.1.10:8096 \
  --restart unless-stopped jellyfied
```

### Static hosting without Docker

`npm run build` produces a static site in `dist/`. Serve it with any web server that falls back to
`index.html` for unknown paths, and edit `dist/config.js` to point `serverUrl` at your Jellyfin
server. In this mode the browser talks to Jellyfin directly, which works because Jellyfin allows
cross-origin requests by default.

The SyncPlay picker needs the container: its suggestions and votes are kept by Jellyfied's nginx,
which asks Jellyfin who is calling. Without it, everything else works and the picker is left out.

## Documentation

- [Features](docs/features.md): everything Jellyfied does, in detail.
- [Configuration](docs/configuration.md): environment variables, real client addresses, HTTPS and
  other notes on running the container.
- [Keyboard shortcuts](docs/keyboard-shortcuts.md) in the player (`?` shows them in the player too),
  and moving around with arrow keys, a TV remote or a gamepad.
- [Compatibility and limitations](docs/compatibility.md): supported Jellyfin versions, and what
  Chromecast, AirPlay, SyncPlay and the subtitle renderers can and can't do.
- [Development](docs/development.md): running it locally, tests, project layout and releasing.
- [Contributing](CONTRIBUTING.md): bug reports, pull requests and translations.
- [Changelog](CHANGELOG.md) and [security policy](SECURITY.md).

## Credits

Jellyfied is an unofficial client. It is not affiliated with or endorsed by the Jellyfin project;
Jellyfin, Chromecast and AirPlay are trademarks of their owners.

Jellyfied is built on React, TanStack Query, React Router, hls.js, JASSUB (libass), libpgs and
Lucide, among others. Every build writes `licenses.txt` next to the site, with the copyright
notices and licence texts of everything it ships; the app links to it from the login screen and
the account menu, and `node scripts/third-party-notices.mjs` prints it.

## License

Copyright (C) 2026 CharlieGolfX.

Jellyfied is free software: you can redistribute it and/or modify it under the terms of the
[GNU General Public License](LICENSE) as published by the Free Software Foundation, either
version 3 of the License, or (at your option) any later version. It comes without any warranty.
Versions up to 1.2.0 were released under version 2 of that license.

The libraries Jellyfied ships with keep their own licenses (see `licenses.txt`). Some of them (hls.js under
the Apache License 2.0, and a part of the subtitle engine under the GPL version 3) can be
combined with version 3 of the GPL but not with version 2, which is why Jellyfied moved to it.

The container image is the Jellyfied site on top of the
[nginx-unprivileged](https://github.com/nginx/docker-nginx-unprivileged) image, which contains
nginx and Alpine Linux packages under their own licenses; their source is available from those
projects. The `licenses` label on the image describes Jellyfied itself.
