# QuietCast

> Record your screen and camera in the browser, cut the video, and download it as MP4.

Record your **screen**, your **camera**, or **both** (camera bubble on top of the screen) with
microphone and computer sound, right in the browser. Then cut it like in CapCut / TikTok and download it.
The whole interface is available in **English and Khmer (ខ្មែរ)**.

QuietCast runs in one of two ways:

| | **Browser only** (e.g. on Vercel) | **With the server** (self-hosted) |
|---|---|---|
| Set up | Deploy `frontend/` alone. Leave `NEXT_PUBLIC_API_URL` unset | Run `frontend/` and `backend/`, set `NEXT_PUBLIC_API_URL` |
| Where recordings go | **Drafts in your own browser** (IndexedDB). Nothing is uploaded or stored on a server | A library on your server (SQLite + files) |
| Cutting / MP4 | In the browser with ffmpeg.wasm | On the server with ffmpeg |
| Folders, tags, share links | – | Yes |

```
QuietCast/
├── frontend/    Next.js 16 + React 19 + Tailwind: recorder, cut editor, drafts / library, share page
└── backend/     Optional. FastAPI + SQLite: storage, streaming, thumbnails, MP4, cutting (ffmpeg)
```

## Features

**Recording (runs in the browser)**
- Modes: Screen, Camera, or Screen + Camera
- Camera bubble: drag it anywhere (also with the arrow keys), 3 sizes, circle / rounded / square, mirror. Move or hide it *while recording*
- Microphone (with a live level meter) and computer / tab sound, mixed together; the browser's built-in mic noise filter
- Quality 720p / 1080p / 1440p at 30 or 60 fps; MP4 (when the browser supports it) or WebM
- Countdown, pause / resume, auto-stop timer, and the timer shown in the tab title

**While recording**
- A sticky control bar: timer, pause, stop, mute mic, show / hide camera, privacy screen, keyboard shortcuts
- **Scenes:** share more screens, windows or tabs and switch between them (Alt+1…9), like OBS
- **Privacy screen** (Alt+B) to hide what you share, e.g. while typing a password
- **Presenter tools:** pen, highlighter, **laser pointer** and **spotlight**. Clicks with the laser or spotlight show a ripple in the video, so viewers see where you clicked
- Audio mixer with a level meter, volume and mute per input
- Title banner, logo / watermark, all changeable live

**After recording**
- Preview, name it, then save it (as a draft in the browser, or to the server library) or download it
- **Cut video** like in CapCut / TikTok: a timeline with frame thumbnails, **Split** at the playhead (S),
  select a piece and **Delete** it, **Delete left / right** (Q / W), drag a cut to fine-tune it, zoom, undo / redo
  (Ctrl+Z / Ctrl+Shift+Z). Playback skips the removed parts, and the result is saved as a new MP4 (the original is kept)
- **Download MP4** (H.264 + AAC) that plays in Telegram, WhatsApp, on phones and in PowerPoint, even when the
  browser recorded WebM

**Server library (self-hosted only)**
- **Folders and tags**, filter by either, sort by date, length, size or name, search titles
- **Share link:** every recording has a watch page (`/watch/<id>`) with the player and a download button
- Rename, download MP4 or the original file, delete

> **About click effects.** A browser page cannot see your mouse clicks in other apps, so QuietCast can't
> highlight those automatically. Instead, pick the laser pointer or spotlight and point and click on the
> live preview: the pointer and the click ripples are drawn into the recording.

## Deploy to Vercel (browser only)

1. Import the GitHub repository in [Vercel](https://vercel.com/new).
2. Set **Root Directory** to `frontend`. Vercel detects Next.js; keep the default build settings.
3. Do **not** set `NEXT_PUBLIC_API_URL`. Deploy.

Or with the Vercel CLI: `cd frontend && npx vercel --prod`.

Good to know:
- **Drafts stay in the browser** that recorded them (on that computer). Clearing the browser's site data deletes
  them, so download the videos you want to keep. The Drafts page shows how much space is used.
- **Cutting and MP4 conversion run on your computer.** The first time, the browser downloads the video tools
  (ffmpeg.wasm, about 30 MB, from the jsDelivr CDN) and caches them. Long or high-resolution videos take a while;
  very large recordings (around 1 GB+) may be too big for the browser.
- Vercel serves the site over HTTPS, which browsers require for screen and camera capture.

## Run it on your computer

Needs Node.js 20+. For the server version also Python 3.10+ and [ffmpeg](https://ffmpeg.org/) on your PATH.
A desktop browser: Chrome or Edge recommended. Firefox works; Safari has limited screen/audio support.

**Browser only** (http://localhost:3000):

```powershell
cd frontend
npm install
npm run dev
```

**With the server:** start the backend (http://localhost:8000, API docs at http://localhost:8000/docs):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\activate        # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

then the frontend, pointed at it:

```powershell
cd frontend
copy .env.local.example .env.local   # contains NEXT_PUBLIC_API_URL=http://localhost:8000
npm install
npm run dev
```

On Windows you can instead run `start.ps1` from the project root, which sets up and opens both servers.

## Run with Docker (with the server)

Needs [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```bash
docker compose up --build -d
```

Open **http://localhost:3300**.

| Container | Port | What it does |
|---|---|---|
| `frontend` | 3300 | The web app |
| `backend` | 8300 | API, storage, ffmpeg |

- **Your recordings** are kept in `backend/storage/` on your disk (change with `STORAGE_PATH`), so they
  survive `docker compose down` and image rebuilds.
- **Useful commands:** `docker compose logs -f backend`, `docker compose ps`, `docker compose down`,
  `docker compose up --build -d` (rebuild after code changes).
- **Ports:** set `FRONTEND_PORT`, `BACKEND_PORT`, `PUBLIC_API_URL` and `CORS_ORIGINS` in `.env` (see
  `.env.example`) and rebuild.
- **On a server:** set `PUBLIC_API_URL` to the address browsers will use (e.g. `https://api.example.com`) and
  `CORS_ORIGINS` to the frontend address, then rebuild. Screen recording needs HTTPS.

## Configuration

| Where | Variable | Default | Purpose |
|---|---|---|---|
| frontend `.env.local` | `NEXT_PUBLIC_API_URL` | unset | Backend URL. Unset = browser-only version (drafts) |
| backend env | `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Allowed frontend origins |
| backend env | `STORAGE_DIR` | `backend/storage` | Where videos, thumbnails and the SQLite DB live |
| backend env | `MAX_UPLOAD_MB` | `4096` | Max upload size |
| backend env | `FFMPEG_PATH` | auto-detected | Path to ffmpeg |

## API (server version)

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Status, and whether ffmpeg is available |
| GET | `/api/recordings?q=&folder=&tag=&sort=` | List / search / filter recordings. `folder=` (empty) means "not in a folder"; `sort` is `newest`, `oldest`, `longest`, `largest` or `title` |
| GET | `/api/library` | Folders and tags in use, with counts |
| POST | `/api/recordings` | Upload (multipart: `file`, `title`, `duration_sec`, `mode`, `width`, `height`, `folder`, `tags` comma-separated) |
| GET | `/api/recordings/{id}` | Metadata |
| PATCH | `/api/recordings/{id}` | Change any of `{ "title": "...", "folder": "...", "tags": ["..."] }` |
| DELETE | `/api/recordings/{id}` | Delete recording and its files |
| GET | `/api/recordings/{id}/file?format=original\|mp4&download=true` | Stream (supports Range) or download |
| GET | `/api/recordings/{id}/thumbnail` | JPEG thumbnail |
| POST | `/api/recordings/{id}/convert` | Make the share-ready MP4 again (normally automatic) |
| POST | `/api/recordings/{id}/cut` | Keep `{ "segments": [{ "start": s, "end": s }, ...] }` (in order), joined into a new MP4 recording |
| POST | `/api/recordings/{id}/trim` | Save `{ "start": s, "end": s }` as a new MP4 recording |
| GET | `/api/recordings/{id}/filmstrip` | A row of small frames across the video (JPEG), for the cut timeline |

## Notes

- Browsers only allow screen/camera capture on **localhost or HTTPS**.
- The server API has **no authentication** yet, and share links work for anyone who can reach the server. Add
  authentication before exposing it to the internet.
- Full *system* audio capture is only available in Chrome/Edge on Windows and ChromeOS. Elsewhere you can
  share a browser tab's audio.
- Earlier versions had AI noise removal and Khmer subtitles (speech to text). Both were removed, so QuietCast
  no longer needs any AI model. Old server recordings keep working; their leftover files are deleted with the recording.
