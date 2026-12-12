"""ffmpeg helpers: thumbnails, share-ready MP4, trimming and subtitles."""
import json
import logging
import subprocess
import tempfile
from pathlib import Path

import httpx

from .config import (
    CAPTIONS_DIR,
    FFMPEG,
    THUMBS_DIR,
    TRANSCRIBER_TIMEOUT_SEC,
    TRANSCRIBER_URL,
    VIDEOS_DIR,
)
from .db import connect, row_to_dict

log = logging.getLogger("media")

def _ffmpeg(args: list[str]) -> tuple[bool, str]:
    if not FFMPEG:
        return False, "ffmpeg is not installed"
    try:
        proc = subprocess.run(
            [FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *args],
            capture_output=True,
            timeout=60 * 60,
        )
        err = proc.stderr.decode(errors="ignore")[-500:]
        if proc.returncode != 0:
            log.warning("ffmpeg failed: %s", err)
        return proc.returncode == 0, err
    except Exception as exc:  # noqa: BLE001
        log.warning("ffmpeg error: %s", exc)
        return False, str(exc)


def _run(args: list[str]) -> bool:
    return _ffmpeg(args)[0]


def make_thumbnail(rec_id: str, filename: str) -> None:
    src = VIDEOS_DIR / filename
    dst = THUMBS_DIR / f"{rec_id}.jpg"
    # Grab a frame ~1s in; fall back to the first frame for very short clips
    ok = _run(["-ss", "1", "-i", str(src), "-frames:v", "1", "-vf", "scale=480:-2", str(dst)])
    if not ok or not dst.exists():
        ok = _run(["-i", str(src), "-frames:v", "1", "-vf", "scale=480:-2", str(dst)])
    if ok and dst.exists():
        with connect() as conn:
            conn.execute("UPDATE recordings SET has_thumbnail = 1 WHERE id = ?", (rec_id,))


def _stream_info(src: Path) -> list[str]:
    """ffmpeg's stream lines for `src` (no output file: ffmpeg prints the input info and exits)."""
    if not FFMPEG:
        return []
    try:
        proc = subprocess.run(
            [FFMPEG, "-hide_banner", "-i", str(src)], capture_output=True, timeout=60
        )
    except Exception:  # noqa: BLE001
        return []
    return [line for line in proc.stderr.decode(errors="ignore").splitlines() if "Stream #" in line]


def _video_codec(src: Path) -> str:
    """Name of the first video stream's codec (e.g. 'h264', 'vp9'), or '' if unknown."""
    for line in _stream_info(src):
        if "Video:" in line:
            return line.split("Video:", 1)[1].strip().split()[0].rstrip(",")
    return ""


def convert_to_mp4(rec_id: str, filename: str) -> None:
    """
    Make a share-ready MP4 (H.264 + AAC, faststart) that plays everywhere:
    Telegram, WhatsApp, phones, PowerPoint.

    Browser recordings are WebM, or fragmented MP4 without a duration; both fail on many
    phones and in Telegram. H.264 input is remuxed (fast, no quality loss); anything else
    is re-encoded.
    """
    src = VIDEOS_DIR / filename
    # never the same path as an uploaded .mp4 original
    out_name = f"{Path(filename).stem}_share.mp4"
    dst = VIDEOS_DIR / out_name
    common = ["-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart"]
    ok = False
    if _video_codec(src) == "h264":
        ok = _run(["-i", str(src), "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy", *common, str(dst)])
    if not ok:
        ok = _run([
            "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
            "-pix_fmt", "yuv420p",
            # H.264 needs even dimensions
            "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            *common,
            str(dst),
        ])
    with connect() as conn:
        if ok and dst.exists():
            conn.execute(
                "UPDATE recordings SET mp4_filename = ?, convert_status = 'done' WHERE id = ?",
                (out_name, rec_id),
            )
        else:
            dst.unlink(missing_ok=True)
            conn.execute("UPDATE recordings SET convert_status = 'failed' WHERE id = ?", (rec_id,))


# ------------------------------------------------------------------ speech to text

def transcriber_health() -> dict:
    """Ask the Sota ASR transcriber service whether it is up and the model is loaded."""
    if not TRANSCRIBER_URL:
        return {"ok": False, "error": "Transcriber disabled (TRANSCRIBER_URL is empty)"}
    try:
        r = httpx.get(f"{TRANSCRIBER_URL}/health", timeout=3)
        r.raise_for_status()
        return r.json()
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": f"Transcriber service not reachable at {TRANSCRIBER_URL} ({type(exc).__name__})"}


def _ts(sec: float, sep: str) -> str:
    ms = int(round(max(0.0, sec) * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d}{sep}{ms:03d}"


def captions_path(rec_id: str, ext: str) -> Path:
    return CAPTIONS_DIR / f"{rec_id}.{ext}"


def _write_captions(rec_id: str, data: dict) -> None:
    caps = data.get("captions", [])
    srt = "".join(f"{i}\n{_ts(c['start'], ',')} --> {_ts(c['end'], ',')}\n{c['text']}\n\n" for i, c in enumerate(caps, 1))
    vtt = "WEBVTT\n\n" + "".join(f"{_ts(c['start'], '.')} --> {_ts(c['end'], '.')}\n{c['text']}\n\n" for c in caps)
    captions_path(rec_id, "srt").write_text(srt, encoding="utf-8")
    captions_path(rec_id, "vtt").write_text(vtt, encoding="utf-8")
    captions_path(rec_id, "txt").write_text(data.get("text", "") + "\n", encoding="utf-8")
    captions_path(rec_id, "json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def _set_transcript(rec_id: str, status: str, error: str | None = None, text: str | None = None) -> None:
    with connect() as conn:
        if text is not None:
            conn.execute(
                "UPDATE recordings SET transcript_status = ?, transcript_error = ?, transcript_text = ? WHERE id = ?",
                (status, error, text, rec_id),
            )
        else:
            conn.execute(
                "UPDATE recordings SET transcript_status = ?, transcript_error = ? WHERE id = ?",
                (status, error, rec_id),
            )


def transcribe_recording(rec_id: str) -> None:
    """
    Speech to text with Sota ASR (Khmer, English, mixed):
      1. extract the audio (16 kHz mono WAV)
      2. send it to the transcriber service
      3. save captions as .vtt / .srt / .txt / .json and the text for search
    """
    with connect() as conn:
        row = row_to_dict(conn.execute("SELECT * FROM recordings WHERE id = ?", (rec_id,)).fetchone())
    if not row:
        return
    src = VIDEOS_DIR / row["filename"]
    try:
        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "speech.wav"
            ok, err = _ffmpeg(["-i", str(src), "-vn", "-map", "0:a:0", "-ac", "1", "-ar", "16000",
                               "-c:a", "pcm_s16le", str(wav)])
            if not ok or not wav.exists():
                no_audio = "matches no streams" in err or "does not contain any stream" in err
                raise RuntimeError("This recording has no audio track" if no_audio else f"Audio extraction failed: {err}")
            with wav.open("rb") as f:
                r = httpx.post(
                    f"{TRANSCRIBER_URL}/transcribe",
                    files={"file": ("speech.wav", f, "audio/wav")},
                    data={"words": "0", "max_width": "42"},
                    timeout=TRANSCRIBER_TIMEOUT_SEC,
                )
            if r.status_code != 200:
                try:
                    detail = r.json().get("detail", r.text)
                except Exception:  # noqa: BLE001
                    detail = r.text
                raise RuntimeError(f"Transcriber error ({r.status_code}): {detail}")
            data = r.json()
        _write_captions(rec_id, data)
    except httpx.HTTPError as exc:
        _set_transcript(rec_id, "failed", f"Cannot reach the transcriber service at {TRANSCRIBER_URL} ({type(exc).__name__})")
        return
    except Exception as exc:  # noqa: BLE001
        log.warning("transcription failed for %s: %s", rec_id, exc)
        _set_transcript(rec_id, "failed", str(exc)[:500])
        return
    _set_transcript(rec_id, "done", None, data.get("text", ""))


def remove_captions(rec_id: str) -> None:
    for ext in ("srt", "vtt", "txt", "json"):
        captions_path(rec_id, ext).unlink(missing_ok=True)


def process_new_recording(rec_id: str, filename: str, transcribe: bool) -> None:
    """After upload: share-ready MP4, then optional subtitles."""
    if FFMPEG:
        convert_to_mp4(rec_id, filename)
    if transcribe:
        transcribe_recording(rec_id)


# ------------------------------------------------------------------ trim / cut

def _has_audio(src: Path) -> bool:
    return any("Audio:" in line for line in _stream_info(src))


_ENCODE = [
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart",
]
_EVEN = "scale=trunc(iw/2)*2:trunc(ih/2)*2"


def cut_recording(rec_id: str, source: str, out_name: str, segments: list[tuple[float, float]]) -> None:
    """
    Keep only `segments` ([start, end] seconds, in order) of `source` and join them into a new
    share-ready MP4 (frame-accurate re-encode), like Split + Delete in a video editor.
    """
    src = VIDEOS_DIR / source
    dst = VIDEOS_DIR / out_name
    if len(segments) == 1:
        start, end = segments[0]
        ok = _run([
            "-ss", f"{start:.3f}", "-to", f"{end:.3f}", "-i", str(src),
            "-map", "0:v:0", "-map", "0:a:0?", "-vf", _EVEN, *_ENCODE, str(dst),
        ])
    else:
        audio = _has_audio(src)
        parts, labels = [], []
        for i, (start, end) in enumerate(segments):
            parts.append(f"[0:v:0]trim=start={start:.3f}:end={end:.3f},setpts=PTS-STARTPTS[v{i}]")
            labels.append(f"[v{i}]")
            if audio:
                parts.append(f"[0:a:0]atrim=start={start:.3f}:end={end:.3f},asetpts=PTS-STARTPTS[a{i}]")
                labels.append(f"[a{i}]")
        n = len(segments)
        outs = "[vc][ac]" if audio else "[vc]"
        parts.append(f"{''.join(labels)}concat=n={n}:v=1:a={1 if audio else 0}{outs}")
        parts.append(f"[vc]{_EVEN}[vout]")
        maps = ["-map", "[vout]"] + (["-map", "[ac]"] if audio else [])
        ok = _run(["-i", str(src), "-filter_complex", ";".join(parts), *maps, *_ENCODE, str(dst)])
    with connect() as conn:
        if ok and dst.exists():
            conn.execute(
                "UPDATE recordings SET mp4_filename = ?, convert_status = 'done', size_bytes = ? WHERE id = ?",
                (out_name, dst.stat().st_size, rec_id),
            )
        else:
            dst.unlink(missing_ok=True)
            conn.execute("UPDATE recordings SET convert_status = 'failed' WHERE id = ?", (rec_id,))
    if ok:
        make_thumbnail(rec_id, out_name)


def trim_recording(rec_id: str, source: str, out_name: str, start: float, end: float) -> None:
    """Cut [start, end] seconds out of `source` into a new share-ready MP4."""
    cut_recording(rec_id, source, out_name, [(start, end)])


def filmstrip_path(rec_id: str) -> Path:
    return THUMBS_DIR / f"{rec_id}_strip.jpg"


FILMSTRIP_FRAMES = 12


def make_filmstrip(rec_id: str, filename: str, duration: float) -> bool:
    """One JPEG with FILMSTRIP_FRAMES small frames side by side, for the cut editor's timeline."""
    dst = filmstrip_path(rec_id)
    rate = FILMSTRIP_FRAMES / duration if duration > 0 else 1
    ok = _run([
        "-i", str(VIDEOS_DIR / filename),
        "-vf", f"fps={rate:.5f},scale=-2:72,tile={FILMSTRIP_FRAMES}x1",
        "-frames:v", "1", "-q:v", "5", str(dst),
    ])
    return ok and dst.exists()
