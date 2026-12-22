import threading
import uuid
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()  # must run before anything from core/ is imported

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from main import run_pipeline
from core.rag_engine import ask_question

app = FastAPI(title="AI Video Assistant API")

# Allow the local Next.js frontend to call this API during development.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Keep each analysis and its RAG chain available for follow-up chat.
sessions = {}
# Background analyses started by the web page.
jobs = {}


class AnalyzeRequest(BaseModel):
    source: str = Field(min_length=1)
    language: str = "english"


class ChatRequest(BaseModel):
    analysis_id: str
    question: str = Field(min_length=1)


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/analyze")
def analyze(request: AnalyzeRequest):
    source = request.source.strip()
    is_link = source.startswith(("http://", "https://"))
    if not is_link and Path(source).resolve().parent != Path("uploads").resolve():
        raise HTTPException(status_code=400, detail="Paste a video link or upload a file.")
    try:
        result = run_pipeline(request.source.strip(), request.language)
        analysis_id = str(uuid.uuid4())

        sessions[analysis_id] = result["rag_chain"]

        return {
            "analysis_id": analysis_id,
            "title": result["title"],
            "transcript": result["transcript"],
            "summary": result["summary"],
            "action_items": result["action_items"],
            "key_decisions": result["key_decisions"],
            "open_questions": result["open_questions"],
        }
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


# A long video can take longer than a browser will wait for one reply,
# so the page starts a job and then checks on it every few seconds.
def run_job(job_id: str, request: AnalyzeRequest):
    try:
        jobs[job_id] = {"status": "done", "result": analyze(request)}
    except HTTPException as exc:
        jobs[job_id] = {"status": "error", "detail": exc.detail}


@app.post("/api/jobs")
def start_job(request: AnalyzeRequest):
    job_id = str(uuid.uuid4())
    jobs[job_id] = {"status": "running"}
    threading.Thread(target=run_job, args=(job_id, request), daemon=True).start()
    return {"job_id": job_id}


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    if job_id not in jobs:
        raise HTTPException(status_code=404, detail="The server restarted. Run the analysis again.")
    return jobs[job_id]


# Saves an uploaded video, then the page analyses it like any other file path.
@app.post("/api/upload")
async def upload(request: Request, filename: str):
    suffix = Path(filename).suffix.lower()
    if suffix not in {".mp4", ".mov", ".mkv", ".webm", ".mp3", ".wav", ".m4a"}:
        raise HTTPException(status_code=400, detail="Choose a video or audio file, such as .mp4.")

    folder = Path("uploads")
    folder.mkdir(exist_ok=True)
    path = folder / f"{uuid.uuid4().hex}{suffix}"
    with path.open("wb") as f:
        async for chunk in request.stream():
            f.write(chunk)

    return {"path": str(path.resolve())}


@app.post("/api/chat")
def chat(request: ChatRequest):
    rag_chain = sessions.get(request.analysis_id)
    if rag_chain is None:
        raise HTTPException(
            status_code=404,
            detail="Analysis not found. Run analysis again and use its new analysis_id.",
        )

    try:
        answer = ask_question(rag_chain, request.question.strip())
        return {"answer": answer}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


# The web page. Keep this last so it doesn't swallow the /api routes.
app.mount("/", StaticFiles(directory="frontend", html=True), name="frontend")
