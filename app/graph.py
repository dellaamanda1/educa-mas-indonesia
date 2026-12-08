"""Orkestrasi LangGraph untuk analisis pendidikan SD."""

from langgraph.graph import END, START, StateGraph

from app import nodes
from app.state import ANALYSIS_STOPPED, MASState

builder = StateGraph(MASState)
for name, operation in (
    ("supervisor", nodes.supervise), ("pengolahan_data", nodes.process_data),
    ("klasterisasi", nodes.cluster), ("analisis", nodes.analyze),
    ("rekomendasi", nodes.recommend),
):
    builder.add_node(name, nodes.agent_node(name, operation))
builder.add_node("validasi", nodes.validate)
builder.add_node("statistik", nodes.statistics)
builder.add_node("laporan", nodes.report)
builder.add_node(ANALYSIS_STOPPED, nodes.review)

builder.add_edge(START, "supervisor")
builder.add_conditional_edges(
    "supervisor", lambda state: ANALYSIS_STOPPED if state.get("status") else "pengolahan_data",
    [ANALYSIS_STOPPED, "pengolahan_data"],
)


def after_data(state):
    if state.get("status"):
        return ANALYSIS_STOPPED
    return "statistik" if state["intent"] == "statistics" else "klasterisasi"


def after_cluster(state):
    if state.get("status"):
        return ANALYSIS_STOPPED
    return "analisis" if state["cluster_result"]["quality"] else "klasterisasi"


def after_validation(state):
    if state.get("status"):
        return ANALYSIS_STOPPED
    return "laporan" if state.get("recommendation") else "rekomendasi"


builder.add_conditional_edges("pengolahan_data", after_data, [ANALYSIS_STOPPED, "statistik", "klasterisasi"])
builder.add_conditional_edges("klasterisasi", after_cluster, [ANALYSIS_STOPPED, "analisis", "klasterisasi"])
builder.add_conditional_edges("analisis", lambda state: ANALYSIS_STOPPED if state.get("status") else "rekomendasi",
                              [ANALYSIS_STOPPED, "rekomendasi"])
builder.add_conditional_edges("rekomendasi", lambda state: ANALYSIS_STOPPED if state.get("status") else "validasi",
                              [ANALYSIS_STOPPED, "validasi"])
builder.add_conditional_edges("validasi", after_validation, [ANALYSIS_STOPPED, "laporan", "rekomendasi"])
for terminal in (ANALYSIS_STOPPED, "statistik", "laporan"):
    builder.add_edge(terminal, END)

graph = builder.compile()
