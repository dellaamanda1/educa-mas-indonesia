"""API dan dashboard lokal EDUCA-MAS."""

from datetime import datetime, timezone
from hashlib import sha256
import os
from pathlib import Path
import re
from typing import Literal
from xml.etree import ElementTree

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from groq import Groq
import pandas as pd
from pydantic import BaseModel, Field

from app.assistant import AssistantUnavailable, ask as ask_assistant
from app.clustering import PARAMETERS
from app.data import FEATURES, FEATURE_NAMES, ROOT, SOURCE, YEAR, calculate_indicators, load_dataset
from app.graph import graph
from app.llm import primary_model_id
from app.tools import select_route
from app.web_pdf import render_pdf
from app.web_runs import AGENTS, FILES, NODE_NAMES, RunManager, history, read_json, run_detail

WEB = ROOT / "web"
RUN_ID = re.compile(r"[0-9a-f]{32}\Z")
SPECIALIZED_MODELS = re.compile(r"whisper|orpheus|safeguard|prompt.guard|llama.guard|embed|^groq/compound", re.I)
INDICATORS = (
    ("Siswa per rombel", "siswa", "Jumlah siswa ÷ jumlah rombongan belajar",
     "Menggambarkan rerata jumlah siswa per kelompok belajar."),
    ("Ruang kelas rusak", "%", "100 × kelas rusak sedang dan berat ÷ seluruh ruang kelas",
     "Mengukur porsi ruang kelas dengan kondisi rusak sedang atau berat."),
    ("Pendidik di bawah S1", "%", "100 × kepala sekolah dan guru < S1 ÷ seluruh kepala sekolah dan guru",
     "Mengukur porsi kepala sekolah dan guru dengan pendidikan terakhir di bawah S1."),
)


class RunRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    mode: Literal["demo", "groq"] = "demo"
    model: str | None = Field(default=None, min_length=1, max_length=160)


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=4000)


class AssistantRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=40)
    page: str | None = Field(default=None, max_length=80)


def get_tests():
    report = ROOT / "artifacts" / "web-test-results.xml"
    if not report.is_file():
        return None
    try:
        suite = ElementTree.parse(report).find(".//testsuite")
        counts = {key: int(suite.get(key, 0)) for key in ("tests", "errors", "failures", "skipped")}
        return {**counts, "passed": counts["tests"] - sum(counts[key] for key in ("errors", "failures", "skipped")),
                "date": datetime.fromtimestamp(report.stat().st_mtime, timezone.utc).isoformat()}
    except (OSError, AttributeError, ValueError, ElementTree.ParseError):
        return None


def create_app(manager=None):
    manager = manager or RunManager()
    api = FastAPI(title="EDUCA-MAS Indonesia", version="1.1")
    api.mount("/web", StaticFiles(directory=WEB), name="web")
    ai_check = {}

    @api.get("/", include_in_schema=False)
    def index():
        return FileResponse(WEB / "index.html")

    @api.get("/api/health")
    def health():
        return {"backend": "online", "groq_configured": bool(os.getenv("GROQ_API_KEY")),
                "groq_check": ai_check, "groq_default_model": primary_model_id(),
                "year": YEAR, "version": api.version}

    @api.post("/api/health/groq")
    def check_groq(request: Request):
        nonlocal ai_check
        if request.headers.get("sec-fetch-site") == "cross-site":
            raise HTTPException(403, "Periksa layanan dari dashboard lokal.")
        date = datetime.now(timezone.utc).isoformat()
        if not os.getenv("GROQ_API_KEY"):
            return {"status": "unconfigured", "date": date}
        try:
            model = primary_model_id()
            with Groq(timeout=8, max_retries=0) as client:
                ids = sorted({item.id for item in client.models.list().data if item.active is not False})
            models = [{"id": item, "selectable": not SPECIALIZED_MODELS.search(item)} for item in ids]
            available = any(item["id"] == model and item["selectable"] for item in models)
            result = {"status": "online" if available else "model_unavailable", "date": date,
                      "model": model, "models": models}
        except Exception as error:
            result = {"status": "error", "date": date, "http_status": getattr(error, "status_code", None)}
        ai_check = result
        return result

    @api.get("/api/bootstrap")
    def bootstrap():
        runs = history(manager.output_root)
        checksum = sha256(Path(manager.dataset).read_bytes()).hexdigest()
        national = None
        for entry in runs:
            if entry["status"] == "completed" and entry["type"] == "national":
                candidate = run_detail(manager.output_root / entry["id"])
                if candidate.get("data_version") == checksum and candidate.get("evaluation"):
                    national = candidate
                    break
        return {"national": national, "latest": runs[0] if runs else None,
                "latest_detail": run_detail(manager.output_root / runs[0]["id"]) if runs else None,
                "source": SOURCE, "year": YEAR, "tests": get_tests(), "team": read_json(WEB / "team.json"),
                "agents": [{"id": node, "name": label, "description": description}
                           for node, (label, description) in AGENTS.items()],
                "indicators": [{"id": key, "label": name, "unit": unit, "formula": formula,
                                "description": description, "full": FEATURE_NAMES[key]}
                               for key, (name, unit, formula, description) in zip(FEATURES, INDICATORS)],
                "parameters": PARAMETERS}

    @api.post("/api/assistant")
    def assistant(payload: AssistantRequest, request: Request):
        if request.headers.get("sec-fetch-site") == "cross-site":
            raise HTTPException(403, "Gunakan asisten dari dashboard lokal.")
        try:
            return ask_assistant([item.model_dump() for item in payload.messages], payload.page)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        except AssistantUnavailable as error:
            raise HTTPException(503, str(error)) from error

    @api.get("/api/graph")
    def get_graph():
        workflow = graph.get_graph()
        return {"nodes": [{"id": node, "label": NODE_NAMES[node]} for node in workflow.nodes],
                "edges": [{"source": edge.source, "target": edge.target,
                           "conditional": edge.conditional} for edge in workflow.edges],
                "studio_url": "https://smith.langchain.com/studio/?baseUrl=http://127.0.0.1:2024"}

    @api.get("/api/dataset")
    def dataset():
        domestic, audit = load_dataset(manager.dataset)
        clean = calculate_indicators(domestic)
        raw = pd.read_csv(manager.dataset, encoding="utf-8-sig")
        raw = raw.rename(columns={raw.columns[-1]: "(Kolom kosong)"} if
                         raw.columns[-1].startswith("Unnamed:") else {})
        return {"audit": {**audit, "raw_columns": len(raw.columns), "processed_columns": len(clean.columns),
                          "missing_raw": int(raw.isna().sum().sum()),
                          "missing_used": int(domestic.isna().sum().sum()),
                          "duplicates": int(raw.duplicated().sum())},
                "raw": {"columns": list(raw.columns), "rows": raw.astype(object).where(raw.notna(), None).values.tolist()},
                "processed": {"columns": list(clean.columns), "rows": clean.values.tolist()}}

    @api.get("/api/dataset/{variant}.csv")
    def dataset_csv(variant: Literal["raw", "processed"]):
        if variant == "raw":
            return FileResponse(manager.dataset, filename=Path(manager.dataset).name, media_type="text/csv")
        frame, _ = load_dataset(manager.dataset)
        return Response(calculate_indicators(frame).to_csv(index=False).encode("utf-8-sig"),
                        media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="indikator.csv"'})

    @api.get("/api/runs")
    def listing():
        return history(manager.output_root)

    @api.post("/api/runs", status_code=202)
    def start(payload: RunRequest, request: Request):
        if request.headers.get("sec-fetch-site") == "cross-site":
            raise HTTPException(403, "Jalankan analisis dari dashboard lokal.")
        query = payload.query.strip()
        if not query:
            raise HTTPException(422, "Masukkan permintaan analisis.")
        if payload.mode == "groq" and not os.getenv("GROQ_API_KEY"):
            raise HTTPException(422, "Kunci Groq belum tersedia di .env pada server.")
        if payload.model and payload.mode != "groq":
            raise HTTPException(422, "Pemilihan model hanya berlaku di mode Groq.")
        catalog = ai_check.get("models")
        model = None
        if payload.mode == "groq":
            model = payload.model or primary_model_id()
            if catalog is None and payload.model:
                raise HTTPException(422, "Muat daftar model Groq sebelum memilih model.")
            if catalog is not None and not any(item["id"] == model and item["selectable"] for item in catalog):
                raise HTTPException(422, "Model ini tidak tersedia untuk analisis. Pilih model dari daftar Groq.")
        job = manager.start(query, payload.mode, model)
        if job is None:
            raise HTTPException(409, "Analisis lain sedang berjalan. Tunggu sampai selesai.")
        return {"id": job.id, "intent": select_route(query)["intent"], "model": model}

    def folder_for(run_id):
        if not RUN_ID.fullmatch(run_id):
            raise HTTPException(404, "Eksekusi tidak ditemukan.")
        folder = manager.output_root / run_id
        if not (folder / "run_report.json").is_file():
            raise HTTPException(404, "Eksekusi tidak ditemukan.")
        return folder

    @api.get("/api/runs/{run_id}")
    def detail(run_id: str):
        return run_detail(folder_for(run_id))

    @api.get("/api/runs/{run_id}/events")
    def events(run_id: str, request: Request):
        job = manager.runs.get(run_id)
        if job is None:
            raise HTTPException(404, "Sesi pemantauan tidak tersedia. Buka riwayat eksekusi.")
        cursor = request.headers.get("Last-Event-ID", "0")
        return StreamingResponse(job.listen(int(cursor) if cursor.isdigit() else 0),
                                 media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    @api.get("/api/runs/{run_id}/files/{filename}")
    def download(run_id: str, filename: str):
        folder = folder_for(run_id)
        if filename == "laporan.pdf":
            return Response(render_pdf(run_detail(folder)), media_type="application/pdf",
                            headers={"Content-Disposition": f'attachment; filename="educa-mas-{run_id[:8]}.pdf"'})
        if filename not in FILES or not (folder / filename).is_file():
            raise HTTPException(404, "Berkas tidak tersedia untuk eksekusi ini.")
        return FileResponse(folder / filename, filename=filename)

    return api


app = create_app()
