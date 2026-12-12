# Third-party notices

This project's own source code is released under the MIT License (see `LICENSE`).
It uses the following third-party work, which keeps its own license.

## ffmpeg.wasm (browser-only version)

- Source: https://github.com/ffmpegwasm/ffmpeg.wasm (`@ffmpeg/ffmpeg`, `@ffmpeg/core`)
- License: the `@ffmpeg/ffmpeg` worker is MIT. `@ffmpeg/core` is FFmpeg compiled to WebAssembly with
  libx264 and other libraries, distributed under the **GPL-2.0-or-later**.
- Used by: `frontend/src/lib/ffmpeg.ts`, to cut videos and make MP4s in the browser. It is **not bundled**:
  the browser downloads it from the jsDelivr CDN at runtime, only when cutting or converting.

## Other dependencies

Next.js, React, Tailwind CSS, FastAPI, ffmpeg and the other packages listed in `frontend/package.json` and
`backend/requirements.txt` are used under their respective licenses. On the server, ffmpeg is called as an
external program and is not bundled.
