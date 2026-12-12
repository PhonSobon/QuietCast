"""API tests. Run from the backend folder: pytest"""
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import pytest

# Isolated storage, and no transcriber, before the app is imported
_TMP = tempfile.mkdtemp(prefix="recorder-test-")
os.environ["STORAGE_DIR"] = _TMP
os.environ["TRANSCRIBER_URL"] = "http://127.0.0.1:9"  # nothing listens here

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from fastapi.testclient import TestClient  # noqa: E402

from app.config import FFMPEG  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c
    shutil.rmtree(_TMP, ignore_errors=True)


@pytest.fixture(scope="module")
def sample_webm() -> bytes:
    if not FFMPEG:
        pytest.skip("ffmpeg not installed")
    out = Path(_TMP) / "sample.webm"
    subprocess.run(
        [FFMPEG, "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=15",
         "-f", "lavfi", "-i", "sine=frequency=440", "-t", "2", "-c:v", "libvpx", "-c:a", "libopus", str(out)],
        check=True,
    )
    return out.read_bytes()


def _upload(client, data: bytes, **form):
    fields = {"title": "Test clip", "duration_sec": "2", "mode": "screen", **form}
    return client.post("/api/recordings", files={"file": ("a.webm", data, "video/webm;codecs=vp8,opus")}, data=fields)


def test_health(client):
    body = client.get("/api/health").json()
    assert body["status"] == "ok"
    assert "denoiser" not in body  # AI noise removal was removed


def test_rejects_non_video(client):
    r = client.post("/api/recordings", files={"file": ("a.txt", b"hello", "text/plain")})
    assert r.status_code == 415


def test_rejects_empty_file(client):
    r = client.post("/api/recordings", files={"file": ("a.webm", b"", "video/webm")})
    assert r.status_code == 400


def test_upload_list_rename_stream_delete(client, sample_webm):
    rec = _upload(client, sample_webm).json()
    rid = rec["id"]
    assert rec["mime_type"] == "video/webm" and rec["size_bytes"] == len(sample_webm)

    assert any(r["id"] == rid for r in client.get("/api/recordings?q=Test").json())
    assert client.get("/api/recordings?q=nomatch").json() == []

    assert client.patch(f"/api/recordings/{rid}", json={"title": "Renamed"}).json()["title"] == "Renamed"

    r = client.get(f"/api/recordings/{rid}/file", headers={"Range": "bytes=0-99"})
    assert r.status_code == 206 and len(r.content) == 100

    r = client.get(f"/api/recordings/{rid}/file?download=true")
    assert "attachment" in r.headers["content-disposition"] and "Renamed" in r.headers["content-disposition"]

    assert client.get(f"/api/recordings/{rid}/thumbnail").status_code == 200  # made by background task

    assert client.delete(f"/api/recordings/{rid}").status_code == 204
    assert client.get(f"/api/recordings/{rid}").status_code == 404
    assert list((Path(_TMP) / "videos").iterdir()) == []


def test_upload_makes_share_ready_mp4_automatically(client, sample_webm):
    rec = _upload(client, sample_webm).json()
    assert rec["convert_status"] == "processing"  # started without pressing "Convert"
    rec = client.get(f"/api/recordings/{rec['id']}").json()  # background task has run
    assert rec["convert_status"] == "done" and rec["has_mp4"]
    data = client.get(f"/api/recordings/{rec['id']}/file?format=mp4").content
    out = Path(_TMP) / "share.mp4"
    out.write_bytes(data)
    info = subprocess.run([FFMPEG, "-hide_banner", "-i", str(out)], capture_output=True, text=True).stderr
    assert "Video: h264" in info and "Audio: aac" in info


def test_convert_to_mp4(client, sample_webm):
    rid = _upload(client, sample_webm).json()["id"]
    client.post(f"/api/recordings/{rid}/convert")
    for _ in range(60):
        rec = client.get(f"/api/recordings/{rid}").json()
        if rec["convert_status"] != "processing":
            break
        time.sleep(0.5)
    assert rec["convert_status"] == "done" and rec["has_mp4"]
    r = client.get(f"/api/recordings/{rid}/file?format=mp4")
    assert r.headers["content-type"] == "video/mp4"


def test_folders_tags_and_sorting(client, sample_webm):
    a = _upload(client, sample_webm, title="Alpha", folder="Lessons", tags="Khmer, demo ,khmer").json()
    assert a["folder"] == "Lessons" and a["tags"] == ["khmer", "demo"]  # trimmed, lower-cased, no duplicates
    b = _upload(client, sample_webm, title="beta").json()
    assert b["folder"] == "" and b["tags"] == []

    r = client.patch(f"/api/recordings/{b['id']}", json={"folder": "Lessons", "tags": ["Demo"]}).json()
    assert r["title"] == "beta" and r["folder"] == "Lessons" and r["tags"] == ["demo"]  # title untouched
    assert client.patch(f"/api/recordings/{b['id']}", json={"title": "  "}).status_code == 422

    ids = [x["id"] for x in client.get("/api/recordings?folder=Lessons&sort=title").json()]
    assert ids == [a["id"], b["id"]]
    assert [x["id"] for x in client.get("/api/recordings?tag=khmer").json()] == [a["id"]]
    unfiled = client.get("/api/recordings?folder=").json()
    assert all(x["folder"] == "" for x in unfiled)

    idx = client.get("/api/library").json()
    assert {"name": "Lessons", "count": 2} in idx["folders"]
    assert idx["tags"][0] == {"name": "demo", "count": 2}
    assert idx["total"] == idx["unfiled"] + sum(f["count"] for f in idx["folders"])

    trimmed = client.post(f"/api/recordings/{a['id']}/trim", json={"start": 0, "end": 1}).json()
    assert trimmed["folder"] == "Lessons" and trimmed["tags"] == ["khmer", "demo"]  # a trim keeps its place


def test_transcribe_fails_cleanly_without_service(client, sample_webm):
    assert client.get("/api/health").json()["transcriber"]["available"] is False
    rid = _upload(client, sample_webm, transcribe="true").json()["id"]
    rec = client.get(f"/api/recordings/{rid}").json()
    assert rec["transcript_status"] == "failed" and not rec["has_transcript"]
    assert "transcriber" in rec["transcript_error"].lower()
    assert client.get(f"/api/recordings/{rid}/captions").status_code == 404
    assert client.get(f"/api/recordings/{rid}/transcript").status_code == 404


def test_captions_served_and_searchable(client, sample_webm):
    from app.media import _set_transcript, _write_captions

    rid = _upload(client, sample_webm).json()["id"]
    data = {"text": "សួស្តី hello world", "captions": [{"start": 0.1, "end": 1.25, "text": "សួស្តី hello world"}]}
    _write_captions(rid, data)
    _set_transcript(rid, "done", None, data["text"])

    vtt = client.get(f"/api/recordings/{rid}/captions")
    assert vtt.status_code == 200 and vtt.text.startswith("WEBVTT")
    assert "00:00:00.100 --> 00:00:01.250" in vtt.text and "សួស្តី" in vtt.text
    srt = client.get(f"/api/recordings/{rid}/captions?format=srt&download=true")
    assert "00:00:00,100 --> 00:00:01,250" in srt.text and "attachment" in srt.headers["content-disposition"]
    assert client.get(f"/api/recordings/{rid}/transcript").json()["text"] == data["text"]
    assert any(r["id"] == rid for r in client.get("/api/recordings?q=សួស្តី").json())  # search transcript text

    client.delete(f"/api/recordings/{rid}")
    assert not list((Path(_TMP) / "captions").glob(f"{rid}.*"))


def test_trim_creates_new_mp4_and_keeps_original(client, sample_webm):
    rid = _upload(client, sample_webm).json()["id"]
    assert client.post(f"/api/recordings/{rid}/trim", json={"start": 1.5, "end": 1.7}).status_code == 400
    r = client.post(f"/api/recordings/{rid}/trim", json={"start": 0.5, "end": 1.5})
    assert r.status_code == 201
    new = client.get(f"/api/recordings/{r.json()['id']}").json()  # background task has run
    assert new["id"] != rid and new["title"].endswith("(trimmed)")
    assert new["convert_status"] == "done" and new["has_mp4"] and new["size_bytes"] > 0
    out = Path(_TMP) / "trimmed.mp4"
    out.write_bytes(client.get(f"/api/recordings/{new['id']}/file").content)
    info = subprocess.run([FFMPEG, "-hide_banner", "-i", str(out)], capture_output=True, text=True).stderr
    assert "Video: h264" in info and "Duration: 00:00:01" in info
    assert client.get(f"/api/recordings/{rid}").status_code == 200  # original still there


def test_cut_joins_kept_segments(client, sample_webm):
    rid = _upload(client, sample_webm).json()["id"]
    bad = client.post(f"/api/recordings/{rid}/cut", json={"segments": [{"start": 1, "end": 1.5}, {"start": 0.2, "end": 0.6}]})
    assert bad.status_code == 400  # out of order
    assert client.post(f"/api/recordings/{rid}/cut", json={"segments": []}).status_code == 422
    r = client.post(f"/api/recordings/{rid}/cut", json={"segments": [{"start": 0, "end": 0.5}, {"start": 1.2, "end": 1.9}]})
    assert r.status_code == 201 and r.json()["duration_sec"] == 1.2
    new = client.get(f"/api/recordings/{r.json()['id']}").json()
    assert new["title"].endswith("(edited)") and new["convert_status"] == "done" and new["size_bytes"] > 0
    out = Path(_TMP) / "cut.mp4"
    out.write_bytes(client.get(f"/api/recordings/{new['id']}/file").content)
    info = subprocess.run([FFMPEG, "-hide_banner", "-i", str(out)], capture_output=True, text=True).stderr
    assert "Video: h264" in info and "Audio: aac" in info, info
    secs = float(info.split("Duration: 00:00:", 1)[1][:5])
    assert 1.1 <= secs <= 1.35, info  # 0.5 s + 0.7 s joined


def test_filmstrip(client, sample_webm):
    rid = _upload(client, sample_webm).json()["id"]
    r = client.get(f"/api/recordings/{rid}/filmstrip")
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg" and r.content[:2] == b"\xff\xd8"
    client.delete(f"/api/recordings/{rid}")
    assert not (Path(_TMP) / "thumbnails" / f"{rid}_strip.jpg").exists()
