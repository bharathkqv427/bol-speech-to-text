import os
import logging
import tempfile
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from threading import Lock

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, String, Text, create_engine, select
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from starlette.concurrency import run_in_threadpool

DATABASE_URL = os.getenv('DATABASE_URL', 'sqlite:///./voice.db')
if DATABASE_URL.startswith('postgres://'):
    DATABASE_URL = DATABASE_URL.replace('postgres://', 'postgresql+psycopg://', 1)
elif DATABASE_URL.startswith('postgresql://'):
    DATABASE_URL = DATABASE_URL.replace('postgresql://', 'postgresql+psycopg://', 1)
engine = create_engine(DATABASE_URL, connect_args={'check_same_thread': False} if DATABASE_URL.startswith('sqlite') else {}, pool_pre_ping=True)
Session = sessionmaker(engine)

class Base(DeclarativeBase): pass
class Transcript(Base):
    __tablename__ = 'transcripts'
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(120))
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

class TranscriptInput(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    text: str = Field(min_length=1, max_length=50000)

def serialize(row):
    return {k: getattr(row, k) for k in ('id', 'title', 'text', 'created_at', 'updated_at')}

@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
    yield

app = FastAPI(title='Bol — multilingual speech workspace', lifespan=lifespan)
app.mount('/static', StaticFiles(directory=Path(__file__).parent / 'static'), name='static')

@app.get('/')
def index(): return FileResponse(Path(__file__).parent / 'static' / 'index.html')

@app.get('/api/health')
def health():
    with engine.connect() as connection:
        connection.exec_driver_sql('SELECT 1')
    return {'status': 'ok', 'model': os.getenv('WHISPER_MODEL', 'base')}

@app.get('/api/transcripts')
def list_transcripts():
    with Session() as db: return [serialize(x) for x in db.scalars(select(Transcript).order_by(Transcript.updated_at.desc())).all()]

@app.post('/api/transcripts', status_code=201)
def create_transcript(data: TranscriptInput):
    with Session.begin() as db:
        row = Transcript(title=data.title.strip(), text=data.text.strip())
        if not row.title or not row.text: raise HTTPException(422, 'Title and text cannot be blank')
        db.add(row); db.flush(); return serialize(row)

@app.put('/api/transcripts/{item_id}')
def update_transcript(item_id: int, data: TranscriptInput):
    with Session.begin() as db:
        row = db.get(Transcript, item_id)
        if not row: raise HTTPException(404, 'Transcript not found')
        row.title, row.text = data.title.strip(), data.text.strip()
        if not row.title or not row.text: raise HTTPException(422, 'Title and text cannot be blank')
        row.updated_at = datetime.now(timezone.utc); db.flush(); return serialize(row)

@app.delete('/api/transcripts/{item_id}', status_code=204)
def delete_transcript(item_id: int):
    with Session.begin() as db:
        row = db.get(Transcript, item_id)
        if not row: raise HTTPException(404, 'Transcript not found')
        db.delete(row)

@lru_cache(maxsize=1)
def model():
    from faster_whisper import WhisperModel
    return WhisperModel(os.getenv('WHISPER_MODEL', 'base'), device=os.getenv('WHISPER_DEVICE', 'cpu'), compute_type=os.getenv('WHISPER_COMPUTE_TYPE', 'int8'))

model_lock = Lock()
def transcribe_file(path):
    with model_lock:
        segments, info = model().transcribe(path, beam_size=5, vad_filter=True, task='transcribe')
        return {'text': ' '.join(s.text.strip() for s in segments).strip(), 'language': info.language, 'language_probability': round(info.language_probability, 2)}

@app.post('/api/transcribe')
async def transcribe(audio: UploadFile = File(...)):
    data = await audio.read(5 * 1024 * 1024 + 1)
    if not data or len(data) > 5 * 1024 * 1024: raise HTTPException(400, 'Audio must be between 1 byte and 5 MB')
    path = None
    try:
        with tempfile.NamedTemporaryFile(suffix='.webm', delete=False) as f:
            f.write(data); path = f.name
        return await run_in_threadpool(transcribe_file, path)
    except Exception as exc:
        logging.exception('Speech transcription failed')
        raise HTTPException(503, 'Transcription failed. Check server model availability and audio format.') from exc
    finally:
        if path and os.path.exists(path): os.unlink(path)
