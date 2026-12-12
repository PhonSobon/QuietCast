# Third-party notices

This project's own source code is released under the MIT License (see `LICENSE`).
It uses the following third-party work, which keeps its own license.

## Sota (សោតៈ) Khmer speech recognition: Sota-ASR-Khmer-26M-ONNX

- Source: https://huggingface.co/muyleanging/Sota-ASR-Khmer-26M-ONNX
- Copyright (c) 2026 Ing Muyleang. All rights reserved.
- License: **preview license**. You may download and run the model for **personal use, evaluation
  and research**. Do **not** redistribute the weights or use them in commercial products without
  written permission from the author. A final license may be published later.
- Used by: `transcriber/` (the service imports the repository's own `sota_infer.py` / `sota_subs.py`
  from the downloaded model folder)

The model is **not** included in this repository and must not be committed. Each user downloads
it to `transcriber/model/` with their own Hugging Face token (`HF_TOKEN`) via
`transcriber/download_model.py`. Do not bake it into Docker images you publish.

## Other dependencies

Next.js, React, Tailwind CSS, FastAPI, ONNX Runtime, ffmpeg and the other packages listed in
`frontend/package.json`, `backend/requirements.txt` and `transcriber/requirements.txt` are used
under their respective licenses. ffmpeg is called as an external program and is not bundled.
