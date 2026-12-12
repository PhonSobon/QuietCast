# QuietCast

> Record your screen and camera in the browser, add Khmer / English subtitles, and share a link. Runs on your own computer.

Record your **screen**, your **camera**, or **both** (camera bubble on top of the screen) with
microphone and computer sound, right in the browser. Then download the video, or save it to a
library on your server where you can organize it, cut it, add subtitles and share a link.
The whole interface is available in **English and Khmer (ខ្មែរ)**.

```
QuietCast/
├── frontend/    Next.js 16 + React 19 + Tailwind: recording UI, library, share page
├── backend/     FastAPI + SQLite: storage, streaming, thumbnails, MP4, cutting (ffmpeg)
└── transcriber/ Speech to text / subtitles: Sota ASR Khmer (ONNX, CPU)
    └── model/   the downloaded model (needs your HF_TOKEN), kept locally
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
- Preview, name it, pick a folder and tags, then save to the library or download
- Every saved recording also gets a share-ready **MP4** (H.264 + AAC) that plays in Telegram, WhatsApp, on phones and in PowerPoint
- Optional auto-save and automatic subtitles

**Library**
- **Folders and tags**, filter by either, sort by date, length, size or name
- Search titles *and* what was said (subtitles)
- **Share link:** every recording has a watch page (`/watch/<id>`) with the player, subtitles and a download button. Anyone who can reach your QuietCast server can open it
- **Cut video** like in CapCut / TikTok: a timeline with frame thumbnails, **Split** at the playhead (S),
  select a piece and **Delete** it, **Delete left / right** (Q / W), drag a cut to fine-tune it, zoom, undo / redo
  (Ctrl+Z / Ctrl+Shift+Z). Playback skips the removed parts, and the result is saved as a new MP4 (the original is kept)
- Rename, download MP4 or the original file, delete

> **About click effects.** A browser page cannot see your mouse clicks in other apps, so QuietCast can't
> highlight those automatically. Instead, pick the laser pointer or spotlight and point and click on the
> live preview: the pointer and the click ripples are drawn into the recording.

## Subtitles: speech to text (Khmer + English)

[Sota-ASR-Khmer-26M-ONNX](https://huggingface.co/muyleanging/Sota-ASR-Khmer-26M-ONNX) turns speech into text.
It handles Khmer, English and both mixed, with a start and end time for every word.

- **Setup.** The model repository needs a Hugging Face token. Copy `.env.example` to `.env` and set
  `HF_TOKEN=hf_...`. `start.ps1` (or `python transcriber/download_model.py`) downloads the model into
  `transcriber/model/` once. `.env` and the model are git-ignored.
- **Use it.**
  - Turn on *Make subtitles* in the record page's **Options** tab, or when saving.
  - Or press *Make subtitles* on any video in the library.
- **What you get.**
  - Subtitles on the video (toggle *Show on video*), also on the share page.
  - A transcript where clicking a line jumps to that moment.
  - SRT / VTT / TXT downloads.
  - Library search also searches what was said.
- **Fast on CPU.** INT8 ONNX Runtime. About 10 s of speech takes about 2 s on a laptop.
- **License (important).** The model is a *preview release* for **personal use, evaluation and research only**.
  Do not redistribute the weights or use them in commercial products without the author's written permission
  (`transcriber/model/LICENSE`). QuietCast's code is MIT, but that does not change the model's terms.

## Requirements

- Node.js 20+ and Python 3.10+
- [ffmpeg](https://ffmpeg.org/) on your PATH (optional; needed for thumbnails, MP4, cutting and subtitles)
- A desktop browser: Chrome or Edge recommended. Firefox works; Safari has limited screen/audio support.

## Run with Docker (easiest)

Needs [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows, macOS or Linux). No GPU needed.

```bash
cp .env.example .env          # Windows: copy .env.example .env
# edit .env and set HF_TOKEN=hf_...   (only needed for subtitles)
docker compose up --build -d
```

Open **http://localhost:3300**. The first start builds the images (several minutes) and downloads the
speech-to-text model into `transcriber/model/`. Later starts take seconds.

| Container | Port | What it does |
|---|---|---|
| `frontend` | 3300 | The web app |
| `backend` | 8300 | API, storage, ffmpeg |
| `transcriber` | 8302 (local only) | Subtitles (Sota ASR Khmer, CPU) |

- **Your recordings** are kept in `backend/storage/` on your disk (change with `STORAGE_PATH`), so they
  survive `docker compose down` and image rebuilds.
- **The model is mounted, not built into the image.** That keeps the image small, and the Khmer model's license
  doesn't allow redistributing it.
- **Useful commands:**

  ```bash
  docker compose logs -f backend       # follow logs
  docker compose ps                    # status / health
  docker compose down                  # stop everything
  docker compose up --build -d         # rebuild after code changes
  ```

- **Ports:** Docker uses 3300 / 8300 / 8302 so it does not clash with other projects or the non-Docker setup. To change them, set `FRONTEND_PORT`, `BACKEND_PORT`, `PUBLIC_API_URL`, `CORS_ORIGINS` and `TRANSCRIBER_PORT` in `.env` and rebuild. If you
  started QuietCast with `start.ps1`, close those windows first.
- **On a server:** set `PUBLIC_API_URL` to the address browsers will use (e.g. `https://api.example.com`) and
  `CORS_ORIGINS` to the frontend address, then rebuild. Screen recording needs HTTPS.

## Run it (without Docker)

**Backend** (http://localhost:8000, API docs at http://localhost:8000/docs):

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\activate        # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

**Speech to text** (http://localhost:8002/health), optional. Needs `HF_TOKEN` in `.env`:

```powershell
cd transcriber
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
python download_model.py          # reads HF_TOKEN from ..\.env
uvicorn app:app --port 8002
```

**Frontend** (http://localhost:3000):

```powershell
cd frontend
npm install
npm run dev
```

On Windows you can instead run `start.ps1` from the project root, which sets everything up and opens all the servers.

## Configuration

| Where | Variable | Default | Purpose |
|---|---|---|---|
| frontend `.env.local` | `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Backend URL |
| backend env | `CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Allowed frontend origins |
| backend env | `STORAGE_DIR` | `backend/storage` | Where videos, thumbnails and the SQLite DB live |
| backend env | `MAX_UPLOAD_MB` | `4096` | Max upload size |
| backend env | `FFMPEG_PATH` | auto-detected | Path to ffmpeg |
| backend env | `TRANSCRIBER_URL` | `http://localhost:8002` | Speech-to-text service (empty string disables it) |
| `.env` (project root) | `HF_TOKEN` | – | Hugging Face token, used once to download the speech-to-text model |

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Status, whether ffmpeg and the speech-to-text service are available |
| GET | `/api/recordings?q=&folder=&tag=&sort=` | List / search / filter recordings. `folder=` (empty) means "not in a folder"; `sort` is `newest`, `oldest`, `longest`, `largest` or `title` |
| GET | `/api/library` | Folders and tags in use, with counts |
| POST | `/api/recordings` | Upload (multipart: `file`, `title`, `duration_sec`, `mode`, `width`, `height`, `folder`, `tags` comma-separated, `transcribe`) |
| GET | `/api/recordings/{id}` | Metadata |
| PATCH | `/api/recordings/{id}` | Change any of `{ "title": "...", "folder": "...", "tags": ["..."] }` |
| DELETE | `/api/recordings/{id}` | Delete recording and its files |
| GET | `/api/recordings/{id}/file?format=original\|mp4&download=true` | Stream (supports Range) or download |
| GET | `/api/recordings/{id}/thumbnail` | JPEG thumbnail |
| POST | `/api/recordings/{id}/convert` | Make the share-ready MP4 again (normally automatic) |
| POST | `/api/recordings/{id}/cut` | Keep `{ "segments": [{ "start": s, "end": s }, ...] }` (in order), joined into a new MP4 recording |
| POST | `/api/recordings/{id}/trim` | Save `{ "start": s, "end": s }` as a new MP4 recording |
| GET | `/api/recordings/{id}/filmstrip` | A row of small frames across the video (JPEG), for the cut timeline |
| POST | `/api/recordings/{id}/transcribe` | Start speech to text (subtitles) in the background |
| GET | `/api/recordings/{id}/captions?format=vtt\|srt\|txt&download=true` | Subtitles / transcript file |
| GET | `/api/recordings/{id}/transcript` | Transcript JSON: text, caption lines and word timings |

## Notes

- Browsers only allow screen/camera capture on **localhost or HTTPS**. To deploy, serve both apps over HTTPS
  and set `NEXT_PUBLIC_API_URL` and `CORS_ORIGINS` to match.
- The API has **no authentication** yet, and share links work for anyone who can reach the server. Add
  authentication before exposing it to the internet.
- Full *system* audio capture is only available in Chrome/Edge on Windows and ChromeOS. Elsewhere you can
  share a browser tab's audio.
- Upgrading from a version with AI noise removal: old recordings keep working. Their noise-removed copies
  are no longer shown, and are deleted from disk when you delete the recording.
