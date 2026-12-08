"""Kontrak state JSON dan respons kelima agent."""

from operator import add
from typing import Annotated, Literal, TypedDict

from pydantic import BaseModel

Intent = Literal["statistics", "profile", "national", "invalid"]
ANALYSIS_STOPPED = "Analisis Terhenti"


class SupervisorDecision(BaseModel):
    intent: Intent
    province: str | None


class DataDecision(BaseModel):
    domestic_rows: int


class ClusterDecision(BaseModel):
    k: int
    quality: bool


class AnalysisDecision(BaseModel):
    labels: list[str]


class RecommendationDecision(BaseModel):
    evidence_ids: list[str]


class MASState(TypedDict, total=False):
    request_id: str
    query: str
    mode: Literal["demo", "groq"]
    model: str
    dataset: str
    artifact_dir: str
    intent: Intent
    scope: Literal["province", "national"]
    province: str | None
    indicator: str | None
    data_version: str
    audit: dict
    features_ref: str
    records: list[dict]
    cluster_result: dict
    metrics: dict
    cluster_attempts: list[dict]
    label_map: dict
    analysis: dict
    evidence: dict
    selection: list[str]
    recommendation: list[dict]
    revision_count: int
    errors: Annotated[list[str], add]
    status: str
    trace: Annotated[list[dict], add]
    output: dict
