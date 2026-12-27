# Seed me home

Follows the torrents of a remote seedbox, brings the finished files home, and helps to sort them on a NAS.

- **Torrents**: list, pause, start or remove the torrents of the seedbox (rTorrent), and choose the ones to bring home.
- **Automatic download**: the finished files are downloaded from the seedbox with SFTP. An interrupted download starts again where it stopped. Above 5 GB, the download must be asked by hand.
- **Files**: browse the downloaded files and the NAS, move a file to the movies or the series with a cleaned name, remove it, or download it in the browser. The browser can resume an interrupted download.
- **Live progress**: while something is being downloaded, the progress is updated every 2 seconds.
- Google sign-in, for the listed users only. English and French.

## How it works

```mermaid
flowchart LR
  browser([Browser]) --> nginx[nginx: frontend]
  nginx -->|/api| backend
  backend -->|XML-RPC| rtorrent[(Seedbox: rTorrent)]
  downloader -->|SFTP| rtorrent
  downloader --> files[(downloaded)]
  backend --> files
  backend --> nas[(NAS)]
  backend <-->|progress files| downloader
```

| Directory          | Content                                                                             |
| ------------------ | ----------------------------------------------------------------------------------- |
| `apps/frontend`    | Angular and Material application                                                    |
| `apps/backend`     | Nest API, under `/api`                                                              |
| `apps/downloader`  | Nest process without API: downloads the files of the seedbox, 4 at the same time    |
| `libs/models`      | Types shared by the applications                                                    |
| `libs/progression` | Progress of each file, one JSON file each, shared by the backend and the downloader |
| `tools/dev`        | Scripts of the development environment                                              |

The backend and the downloader only communicate with the files of `PATH_PROGRESS`: there is no database. A file being downloaded has the extension `.part`.

## Configuration

Everything is configured with environment variables. "Both" means the backend and the downloader.

### Security

The backend refuses to start if `AUTHENT_JWT_SECRET` or `USERS_AUTHORIZED` is missing or unsafe.

| Variable                      | Used by | Content                                                                                                     |
| ----------------------------- | ------- | ----------------------------------------------------------------------------------------------------------- |
| `AUTHENT_JWT_SECRET`          | backend | Private random value, for example the result of `openssl rand -hex 32`                                      |
| `USERS_AUTHORIZED`            | backend | Google emails or Google account ids of the users, separated by commas. Display names are not accepted       |
| `USERS_ADMIN`                 | backend | Same format. Administrators must also be in `USERS_AUTHORIZED`. Only they can see and change the torrents   |
| `AUTHENT_GOOGLE_CLIENTID`     | backend | [Google OAuth client](https://console.cloud.google.com/apis/credentials), of type "Web application"         |
| `AUTHENT_GOOGLE_CLIENTSECRET` | backend | Secret of this client                                                                                       |
| `AUTHENT_GOOGLE_CALLBACKURL`  | backend | `https://<public address>/api/authentication/google/callback`, also declared as redirect URI in this client |

### Directories

| Variable        | Used by | Content                                                                  |
| --------------- | ------- | ------------------------------------------------------------------------ |
| `PATH_DOWNLOAD` | both    | Files brought home                                                       |
| `PATH_PROGRESS` | both    | Progress of the downloads. The same directory for both, or nothing works |
| `PATH_NAS`      | backend | NAS                                                                      |
| `PATH_MOVIES`   | backend | Movies, relative to `PATH_NAS`                                           |
| `PATH_SERIES`   | backend | Series, relative to `PATH_NAS`                                           |

### Seedbox

Without `SEEDBOX_MODE`, nothing is asked to the seedbox: the application only manages the files.

| Variable                               | Used by    | Content                                                                               |
| -------------------------------------- | ---------- | ------------------------------------------------------------------------------------- |
| `SEEDBOX_MODE`                         | both       | `xmlrpc` to use a seedbox                                                             |
| `SEEDBOX_HOST`, `SEEDBOX_PORT`         | backend    | Address of the XML-RPC interface of rTorrent                                          |
| `SEEDBOX_PATH`                         | backend    | Its path, for example `/RPC2`                                                         |
| `SEEDBOX_USER`, `SEEDBOX_PASS`         | backend    | Its account, if needed                                                                |
| `SEEDBOX_FTP_HOST`, `SEEDBOX_FTP_PORT` | downloader | Address of the SFTP server                                                            |
| `SEEDBOX_FTP_USER`, `SEEDBOX_FTP_PASS` | downloader | Its account                                                                           |
| `SEEDBOX_FTP_PATH`                     | both       | Directory of the finished torrents: the same path with SFTP and in the rTorrent files |
| `SEEDBOX_FTP_DISABLED`                 | downloader | `true` to download nothing                                                            |

### Others

| Variable    | Used by | Default                     | Content                                                |
| ----------- | ------- | --------------------------- | ------------------------------------------------------ |
| `PORT`      | backend | `4002`, `3000` in the image | Port of the API                                        |
| `LOG_LEVEL` | both    | `LOG`                       | `VERBOSE`, `DEBUG`, `LOG`, or `WARN` (with the errors) |

## Development

### With Docker

Nothing else to install: this starts the application and a small seedbox (rTorrent and SFTP) to try everything without risk.

```bash
docker compose up --build --watch
```

The application is on <http://localhost:4200> and ruTorrent on <http://localhost:8080>. The sources are copied in the container at each change, and the application restarts by itself.

Add a torrent with random content (name, then size in MB). The download starts within a minute.

```bash
docker compose exec app node tools/dev/sample-torrent.mjs My.Movie.2021 300
```

Open a session without Google: paste the result in the console of the browser. Add `--user` to not be administrator.

```bash
docker compose exec app node tools/dev/token.mjs
```

To sign in with Google, copy `.env.example` to `.env` and fill it.

Stop everything and remove the data of this environment:

```bash
docker compose down --volumes
```

### Without Docker

With Node 24.15 or later, and the variables above in the environment or in a `.env` file at the root (read by Nx):

```bash
npm ci
```

```bash
npx nx run-many --target=serve --projects=frontend,backend,downloader
```

The development server sends `/api` to the backend, on port 4002.

### Checks

The CI runs the same ones on each pull request.

```bash
npm test
```

```bash
npm run lint
```

```bash
npm run build
```

## Deployment

One image contains the three applications. It runs as three containers which share their volumes:

| Container  | Image                  | Command                                                                                | Volumes                                         |
| ---------- | ---------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------- |
| backend    | `bibulle/seed-me-home` | default one: copies the frontend in `/frontend`, then starts the API on port 3000      | `/frontend`, `/nas`, `/downloaded`, `/progress` |
| downloader | `bibulle/seed-me-home` | `node dist/apps/downloader/main.js`                                                    | `/downloaded`, `/progress`                      |
| web server | `nginx`                | serves `/frontend`, answers `index.html` to unknown paths, sends `/api` to the backend | `/frontend`                                     |

`GET /api/health` is public, and tells if the backend is alive and its version. The production runs on Kubernetes, described in the repository `myKubernetesConfig` and deployed by ArgoCD.

## Docker image

The image runs on Node 24 (LTS), like the CI. It writes only in its volumes, so it can run as any user (`--user node`, or `runAsUser` in Kubernetes) who can write in `/frontend`, `/nas`, `/downloaded` and `/progress`.

In `package.json`, `dependencies` only contains what the servers need when they run: everything else, including what the frontend uses, goes in `devDependencies` to keep the image small.

## Versions and releases

Versions are managed by [release-please](https://github.com/googleapis/release-please) from the commit messages ([Conventional Commits](https://www.conventionalcommits.org/)). Never change the version by hand.

| Commit                                | Next version   |
| ------------------------------------- | -------------- |
| `fix: ...`                            | patch          |
| `feat: ...`                           | minor          |
| `fix!: ...` or `BREAKING CHANGE: ...` | major          |
| `chore:`, `docs:`, `ci:`, `test:`...  | no new version |

1. On a pull request, the CI runs the checks and builds the Docker image without publishing it.
2. After the merge on `master`, release-please opens or updates the **Release PR** (version and `CHANGELOG.md`). Nothing is deployed yet.
3. Merging the Release PR creates the release `vX.Y.Z`, publishes `bibulle/seed-me-home:VX.Y.Z` and updates `myKubernetesConfig`, then ArgoCD deploys.

GitHub secrets: `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` and `ACTIONS_TOKEN` (write access to `myKubernetesConfig`). In the repository settings, _Actions > General > Workflow permissions_, "Allow GitHub Actions to create and approve pull requests" must be checked.
