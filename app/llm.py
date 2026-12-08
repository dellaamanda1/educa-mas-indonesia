"""Konfigurasi Groq dan redaksi kredensial."""

from functools import lru_cache
import os
import re

from dotenv import load_dotenv
from langchain_groq import ChatGroq

from app.data import ROOT

DEFAULT_MODEL = "qwen/qwen3.8-27b"
DEFAULT_FALLBACK_MODEL = "openai/gpt-oss-20b"
SECRET = re.compile(r"(?i)\b(?:gsk_|lsv2_|ls__)[a-z0-9_-]+")
load_dotenv(ROOT / ".env")


def redact(text):
    return SECRET.sub("[REDACTED]", text)


@lru_cache(maxsize=2)
def groq_model(model=None):
    model = model or primary_model_id()
    kwargs = {"reasoning_effort": "none"} if model == DEFAULT_MODEL else {}
    return ChatGroq(model=model, temperature=0, timeout=25, max_retries=0, **kwargs)


def primary_model_id():
    return os.getenv("GROQ_MODEL") or DEFAULT_MODEL


def fallback_model_id():
    return os.getenv("GROQ_FALLBACK_MODEL", DEFAULT_FALLBACK_MODEL).strip()
