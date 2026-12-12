import json
import logging
import re
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Literal

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from .config import CORS_ORIGINS, FFMPEG, MAX_UPLOAD_MB, THUMBS_DIR, TRANSCRIBER_URL, VIDEOS_DIR
from .db import connect, init_db, row_to_dict
from .media import (
    captions_path,
    FILMSTRIP_FRAMES,
    convert_to_mp4,
    cut_recording,
    filmstrip_path,
    make_filmstrip,
    make_thumbnail,
    process_new_recording,
    remove_captions,
    transcribe_recording,
    transcriber_health,
)

logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="QuietCast API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ALLOWED_TYPES = {"video/webm": ".webm", "video/mp4": ".mp4", "video/x-matroska": ".mkv"}
CHUNK = 1024 * 1024


class Recording(BaseModel):
    id: str
    title: str
    mime_type: str
    size_bytes: int
    duration_sec: float
    mode: str
    width: int | None
    height: int | None
    has_thumbnail: bool
    has_mp4: bool
    convert_status: str
    has_transcript: bool
    transcript_status: str
    transcript_error: str | None
    folder: str
    tags: list[str]
    created_at: str


class RecordingUpdate(BaseModel):
    """Only the fields that are sent are changed."""
    title: str | None = Field(default=None, min_length=1, max_length=200)
    folder: str | None = Field(default=None, max_length=60)
    tags: list[str] | None = Field(default=None, max_length=20)


def _clean_tags(tags: list[str]) -> list[str]:
    """Trimmed, lower-cased, de-duplicated tags of at most 30 characters, order kept."""
    out: list[str] = []
    for t in tags:
        t = " ".join(t.split()).lower()[:30]
        if t and t not in out:
            out.append(t)
    return out


def _load_tags(raw: str | None) -> list[str]:
    try:
        tags = json.loads(raw or "[]")
        return [str(t) for t in tags] if isinstance(tags, list) else []
    except ValueError:
        return []


def _serialize(row: dict) -> Recording:
    return Recording(
        id=row["id"],
        title=row["title"],
        mime_type=row["mime_type"],
        size_bytes=row["size_bytes"],
        duration_sec=row["duration_sec"],
        mode=row["mode"],
        width=row["width"],
        height=row["height"],
        has_thumbnail=bool(row["has_thumbnail"]),
        has_mp4=bool(row["mp4_filename"]),
        convert_status=row["convert_status"],
        has_transcript=(row.get("transcript_status") or "none") == "done",
        transcript_status=row.get("transcript_status") or "none",
        transcript_error=row.get("transcript_error"),
        folder=row.get("folder") or "",
        tags=_load_tags(row.get("tags")),
        created_at=row["created_at"],
    )


def _get_row(rec_id: str) -> dict:
    with connect() as conn:
        row = row_to_dict(conn.execute("SELECT * FROM recordings WHERE id = ?", (rec_id,)).fetchone())
    if not row:
        raise HTTPException(404, "Recording not found")
    return row


def _safe_name(title: str) -> str:
    return re.sub(r"[^\w\- ]+", "", title).strip().replace(" ", "_")[:80] or "recording"


@app.get("/api/health")
def health() -> dict:
    tr = transcriber_health()
    return {
        "status": "ok",
        "ffmpeg": bool(FFMPEG),
        "transcriber": {"available": bool(tr.get("ok")) and bool(FFMPEG), "languages": tr.get("languages"), "error": tr.get("error")},
    }


def _mark_transcribing(rec_id: str) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE recordings SET transcript_status = 'processing', transcript_error = NULL WHERE id = ?", (rec_id,)
        )


SORTS = {
    "newest": "created_at DESC",
    "oldest": "created_at ASC",
    "longest": "duration_sec DESC, created_at DESC",
    "largest": "size_bytes DESC, created_at DESC",
    "title": "title COLLATE NOCASE ASC",
}


@app.get("/api/recordings", response_model=list[Recording])
def list_recordings(
    q: str | None = None,
    folder: str | None = None,
    tag: str | None = None,
    sort: Literal["newest", "oldest", "longest", "largest", "title"] = "newest",
) -> list[Recording]:
    """List recordings. `folder=""` means "not in a folder"; leave it out for all folders."""
    where, params = [], []
    if q:
        where.append("(title LIKE ? OR transcript_text LIKE ?)")  # search inside transcripts too
        params += [f"%{q}%", f"%{q}%"]
    if folder is not None:
        where.append("folder = ?")
        params.append(folder.strip())
    sql = "SELECT * FROM recordings"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += f" ORDER BY {SORTS[sort]}"
    with connect() as conn:
        rows = [_serialize(dict(r)) for r in conn.execute(sql, params).fetchall()]
    if tag:
        tag = tag.strip().lower()
        rows = [r for r in rows if tag in r.tags]
    return rows


@app.get("/api/library")
def library_index() -> dict:
    """Folders and tags in use, with how many recordings each has (for the library sidebar)."""
    with connect() as conn:
        rows = conn.execute("SELECT folder, tags FROM recordings").fetchall()
    folders: dict[str, int] = {}
    tags: dict[str, int] = {}
    for r in rows:
        folders[r["folder"] or ""] = folders.get(r["folder"] or "", 0) + 1
        for t in _load_tags(r["tags"]):
            tags[t] = tags.get(t, 0) + 1
    return {
        "total": len(rows),
        "unfiled": folders.pop("", 0),
        "folders": [{"name": k, "count": v} for k, v in sorted(folders.items(), key=lambda kv: kv[0].lower())],
        "tags": [{"name": k, "count": v} for k, v in sorted(tags.items(), key=lambda kv: (-kv[1], kv[0]))],
    }


@app.post("/api/recordings", response_model=Recording, status_code=201)
async def upload_recording(
    background: BackgroundTasks,
    file: UploadFile = File(...),
    title: str = Form("Untitled recording"),
    duration_sec: float = Form(0),
    mode: Literal["screen", "camera", "screen_camera"] = Form("screen"),
    width: int | None = Form(None),
    height: int | None = Form(None),
    transcribe: bool = Form(False),
    folder: str = Form(""),
    tags: str = Form(""),  # comma-separated
) -> Recording:
    mime = (file.content_type or "").split(";")[0].strip().lower()
    if mime not in ALLOWED_TYPES:
        raise HTTPException(415, f"Unsupported file type: {file.content_type}")

    rec_id = uuid.uuid4().hex
    filename = f"{rec_id}{ALLOWED_TYPES[mime]}"
    dst = VIDEOS_DIR / filename
    limit = MAX_UPLOAD_MB * CHUNK
    size = 0
    try:
        with dst.open("wb") as out:
            while chunk := await file.read(CHUNK):
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f"File exceeds {MAX_UPLOAD_MB} MB limit")
                out.write(chunk)
    except BaseException:
        dst.unlink(missing_ok=True)
        raise
    if size == 0:
        dst.unlink(missing_ok=True)
        raise HTTPException(400, "Empty file")

    row = {
        "id": rec_id,
        "title": title.strip()[:200] or "Untitled recording",
        "filename": filename,
        "mime_type": mime,
        "size_bytes": size,
        "duration_sec": max(0.0, duration_sec),
        "mode": mode,
        "width": width,
        "height": height,
        "has_thumbnail": 0,
        # a share-ready MP4 is made in the background whenever ffmpeg is available
        "mp4_filename": filename if mime == "video/mp4" and not FFMPEG else None,
        "convert_status": "processing" if FFMPEG else ("done" if mime == "video/mp4" else "none"),
        "transcript_status": "none",
        "folder": folder.strip()[:60],
        "tags": json.dumps(_clean_tags(tags.split(",")), ensure_ascii=False),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    cols = ", ".join(row)
    marks = ", ".join("?" for _ in row)
    with connect() as conn:
        conn.execute(f"INSERT INTO recordings ({cols}) VALUES ({marks})", tuple(row.values()))
    background.add_task(make_thumbnail, rec_id, filename)
    want_transcript = transcribe and bool(TRANSCRIBER_URL) and bool(FFMPEG)
    if want_transcript:
        _mark_transcribing(rec_id)
        row["transcript_status"] = "processing"
    if want_transcript or FFMPEG:
        background.add_task(process_new_recording, rec_id, filename, want_transcript)
    return _serialize(row)


@app.get("/api/recordings/{rec_id}", response_model=Recording)
def get_recording(rec_id: str) -> Recording:
    return _serialize(_get_row(rec_id))


@app.patch("/api/recordings/{rec_id}", response_model=Recording)
def update_recording(rec_id: str, body: RecordingUpdate) -> Recording:
    _get_row(rec_id)
    changes: dict[str, str] = {}
    if body.title is not None:
        if not body.title.strip():
            raise HTTPException(422, "Title cannot be empty")
        changes["title"] = body.title.strip()
    if body.folder is not None:
        changes["folder"] = body.folder.strip()
    if body.tags is not None:
        changes["tags"] = json.dumps(_clean_tags(body.tags), ensure_ascii=False)
    if changes:
        sets = ", ".join(f"{k} = ?" for k in changes)  # keys come from the fixed list above
        with connect() as conn:
            conn.execute(f"UPDATE recordings SET {sets} WHERE id = ?", (*changes.values(), rec_id))
    return _serialize(_get_row(rec_id))


@app.delete("/api/recordings/{rec_id}", status_code=204)
def delete_recording(rec_id: str) -> None:
    row = _get_row(rec_id)
    (VIDEOS_DIR / row["filename"]).unlink(missing_ok=True)
    for extra in (row["mp4_filename"], row.get("denoised_filename")):
        if extra and extra != row["filename"]:
            (VIDEOS_DIR / extra).unlink(missing_ok=True)
    (THUMBS_DIR / f"{rec_id}.jpg").unlink(missing_ok=True)
    filmstrip_path(rec_id).unlink(missing_ok=True)
    remove_captions(rec_id)
    with connect() as conn:
        conn.execute("DELETE FROM recordings WHERE id = ?", (rec_id,))


@app.get("/api/recordings/{rec_id}/file")
def get_file(
    rec_id: str, format: Literal["original", "mp4"] = "original", download: bool = False
):
    row = _get_row(rec_id)
    if format == "mp4":
        if not row["mp4_filename"]:
            raise HTTPException(404, "MP4 version not available - convert it first")
        name, mime = row["mp4_filename"], "video/mp4"
    else:
        name, mime = row["filename"], row["mime_type"]
    path = VIDEOS_DIR / name
    if not path.exists():
        raise HTTPException(404, "File missing on disk")
    return FileResponse(
        path,
        media_type=mime,
        filename=f"{_safe_name(row['title'])}{path.suffix}",
        content_disposition_type="attachment" if download else "inline",
    )


@app.get("/api/recordings/{rec_id}/thumbnail")
def get_thumbnail(rec_id: str):
    path = THUMBS_DIR / f"{rec_id}.jpg"
    if not path.exists():
        raise HTTPException(404, "No thumbnail")
    return FileResponse(path, media_type="image/jpeg")


@app.post("/api/recordings/{rec_id}/convert", response_model=Recording)
def convert(rec_id: str, background: BackgroundTasks) -> Recording:
    if not FFMPEG:
        raise HTTPException(501, "ffmpeg is not installed on the server")
    row = _get_row(rec_id)
    if row["mp4_filename"] or row["convert_status"] == "processing":
        return _serialize(row)
    with connect() as conn:
        conn.execute("UPDATE recordings SET convert_status = 'processing' WHERE id = ?", (rec_id,))
    background.add_task(convert_to_mp4, rec_id, row["filename"])
    return _serialize(_get_row(rec_id))


class TrimRequest(BaseModel):
    start: float = Field(ge=0)
    end: float = Field(gt=0)


class Segment(BaseModel):
    start: float = Field(ge=0)
    end: float = Field(gt=0)


class CutRequest(BaseModel):
    """The parts to KEEP, in order. Everything else is cut out."""
    segments: list[Segment] = Field(min_length=1, max_length=200)


def _new_cut(row: dict, segments: list[tuple[float, float]], suffix: str, background: BackgroundTasks) -> Recording:
    """Save the kept `segments` of `row` as a NEW recording (share-ready MP4). The original is untouched."""
    if not FFMPEG:
        raise HTTPException(501, "ffmpeg is not installed on the server")
    limit = row["duration_sec"] or float("inf")
    clean: list[tuple[float, float]] = []
    for start, end in segments:
        end = min(end, limit)
        if end - start < 0.05:
            continue  # nothing left of it after clamping
        if clean and start < clean[-1][1] - 1e-3:
            raise HTTPException(400, "Segments must be in order and must not overlap")
        clean.append((start, end))
    total = sum(e - s for s, e in clean)
    if total < 0.5:
        raise HTTPException(400, "The part you keep must be at least 0.5 seconds long")
    new_id = uuid.uuid4().hex
    filename = f"{new_id}.mp4"
    new = {
        "id": new_id,
        "title": f"{row['title']} ({suffix})"[:200],
        "filename": filename,
        "mime_type": "video/mp4",
        "size_bytes": 0,
        "duration_sec": round(total, 3),
        "mode": row["mode"],
        "width": row["width"],
        "height": row["height"],
        "has_thumbnail": 0,
        "mp4_filename": None,
        "convert_status": "processing",  # becomes "done" when the file exists
        "transcript_status": "none",
        "folder": row.get("folder") or "",
        "tags": row.get("tags") or "[]",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    cols = ", ".join(new)
    marks = ", ".join("?" for _ in new)
    with connect() as conn:
        conn.execute(f"INSERT INTO recordings ({cols}) VALUES ({marks})", tuple(new.values()))
    background.add_task(cut_recording, new_id, row["filename"], filename, clean)
    return _serialize(new)


@app.post("/api/recordings/{rec_id}/trim", response_model=Recording, status_code=201)
def trim(rec_id: str, body: TrimRequest, background: BackgroundTasks) -> Recording:
    """Save [start, end] as a new recording. The original is left untouched."""
    return _new_cut(_get_row(rec_id), [(body.start, body.end)], "trimmed", background)


@app.post("/api/recordings/{rec_id}/cut", response_model=Recording, status_code=201)
def cut(rec_id: str, body: CutRequest, background: BackgroundTasks) -> Recording:
    """Keep only the given segments, joined in order, as a new recording. The original is left untouched."""
    return _new_cut(_get_row(rec_id), [(s.start, s.end) for s in body.segments], "edited", background)


@app.get("/api/recordings/{rec_id}/filmstrip")
def get_filmstrip(rec_id: str):
    """A row of small frames across the whole video (made once, then cached), for the cut timeline."""
    row = _get_row(rec_id)
    path = filmstrip_path(rec_id)
    if not path.exists():
        if not FFMPEG:
            raise HTTPException(501, "ffmpeg is not installed on the server")
        name = row["mp4_filename"] or row["filename"]
        if not (VIDEOS_DIR / name).exists() or not make_filmstrip(rec_id, name, row["duration_sec"]):
            raise HTTPException(404, "Could not make a filmstrip")
    return FileResponse(path, media_type="image/jpeg", headers={"X-Frames": str(FILMSTRIP_FRAMES)})


@app.post("/api/recordings/{rec_id}/transcribe", response_model=Recording)
def transcribe(rec_id: str, background: BackgroundTasks) -> Recording:
    """Speech to text (Khmer, English, mixed) with Sota ASR; makes subtitles. Runs in the background."""
    if not FFMPEG:
        raise HTTPException(501, "ffmpeg is not installed on the server")
    if not TRANSCRIBER_URL:
        raise HTTPException(501, "Speech to text is disabled (TRANSCRIBER_URL is empty)")
    row = _get_row(rec_id)
    if row["transcript_status"] == "processing":
        return _serialize(row)
    _mark_transcribing(rec_id)
    background.add_task(transcribe_recording, rec_id)
    return _serialize(_get_row(rec_id))


@app.get("/api/recordings/{rec_id}/transcript")
def get_transcript(rec_id: str):
    """Full transcript: text, caption lines with times, and word timings."""
    _get_row(rec_id)
    path = captions_path(rec_id, "json")
    if not path.exists():
        raise HTTPException(404, "No transcript yet")
    return FileResponse(path, media_type="application/json")


@app.get("/api/recordings/{rec_id}/captions")
def get_captions(rec_id: str, format: Literal["vtt", "srt", "txt"] = "vtt", download: bool = False):
    """Subtitles as WebVTT (for the player), SRT (for YouTube / editors) or plain text."""
    row = _get_row(rec_id)
    path = captions_path(rec_id, format)
    if not path.exists():
        raise HTTPException(404, "No subtitles yet")
    media = {"vtt": "text/vtt", "srt": "application/x-subrip", "txt": "text/plain"}[format]
    return FileResponse(
        path,
        media_type=f"{media}; charset=utf-8",
        filename=f"{_safe_name(row['title'])}.{format}",
        content_disposition_type="attachment" if download else "inline",
    )
