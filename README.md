# Bol — multilingual speech workspace

Bol is a speech-to-text workspace built for the Procucev hiring assignment. It records short audio chunks in the browser, transcribes them on the server with the open-source `faster-whisper` implementation of Whisper, and lets users create, read, update, delete, search and copy transcripts. Hindi, English and mixed speech are supported by the multilingual model, though recognition quality varies with accents, noise, language switching, model size and chunk boundaries.

## Deploy to Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/bharathkqv427/bol-speech-to-text)

The blueprint creates a free web service and PostgreSQL database, subject to your Render account limits. It uses the multilingual tiny model to reduce memory requirements; deployment and Hindi-English accuracy still require verification. Free databases expire and free services sleep when idle. This prototype has no authentication; use only nonsensitive test data. See [DEPLOYMENT.md](DEPLOYMENT.md) for the verification checklist.

## Run with Docker

Install Docker Desktop, start its engine, then run:

```bash
docker compose up --build
```

Open http://localhost:8000 and allow microphone access. The first recording downloads the Whisper model from Hugging Face and can take several minutes; later requests reuse the model. Docker Compose uses PostgreSQL 16 and persists both database and model cache in Docker volumes. Recordings are processed in roughly five-second chunks, so this is **near-real-time**, not word-by-word streaming; CPU processing and a busy server add latency. Stop recording and wait for processing to finish before saving. No audio is stored after transcription.

To stop: `docker compose down`. To erase saved data, remove the PostgreSQL volume deliberately with Docker's volume tools.

## Configuration and cloud deployment

The included Dockerfile can be deployed to a container host that supports a persistent PostgreSQL service, HTTPS and sufficient memory/CPU. Set `DATABASE_URL` to a SQLAlchemy psycopg URL such as `postgresql+psycopg://USER:PASSWORD@HOST:5432/DB`, `PORT` to the assigned HTTP port, and optionally `WHISPER_MODEL` (default `base`), `WHISPER_DEVICE` (default `cpu`) and `WHISPER_COMPUTE_TYPE` (default `int8`). Cloud PostgreSQL providers may require `?sslmode=require`. Persist `HF_HOME` or pre-download the model to avoid repeated cold-start downloads. Base is a speed/quality compromise; multilingual `small` may improve accuracy at greater resource cost. The default SQLite database is for local development only. Browser microphone access requires HTTPS or localhost.

This is an assessment prototype: **it has no authentication or user isolation**. Anyone with access can read, edit and delete all transcripts. Do not expose it to the public or use sensitive recordings without adding authentication, authorization, abuse protection, resource limits, and an appropriate privacy policy. Model inference is serialized per process, and multiple workers would each load a separate model. Database tables are created on startup; production use should add migrations. Audio is sent to the application server, not a third-party transcription API.

## API

- `GET /api/health` — database connectivity and configured model
- `GET /api/transcripts` — list saved transcripts
- `POST /api/transcripts` — create `{ "title": "...", "text": "..." }`
- `PUT /api/transcripts/{id}` — replace title and text
- `DELETE /api/transcripts/{id}` — delete
- `POST /api/transcribe` — multipart `audio` file (maximum 5 MB)

FastAPI's interactive API reference is available at `/docs`.

## Honest scope

The UI displays incremental results after each audio chunk rather than streaming partial words. Chunk boundaries can cut words; language detection is per chunk. Whisper can hallucinate or miss speech, especially with short or noisy clips. The app does not implement text-to-speech; the assignment's principal request is speech-to-text.
