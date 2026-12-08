"""CLI EDUCA-MAS Indonesia."""

import argparse
import os
from pathlib import Path
import sys
from uuid import uuid4

from app.data import ARTIFACTS, DATASET
from app.graph import graph
from app.llm import redact
from app.reporting import OUTPUTS, export_graph, export_run, markdown


def invoke(query, mode, dataset=DATASET, artifact_dir=ARTIFACTS):
    return graph.invoke({
        "request_id": uuid4().hex, "query": redact(query), "mode": mode,
        "dataset": str(dataset), "artifact_dir": str(artifact_dir),
    }, config={"recursion_limit": 20})


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATASET)
    parser.add_argument("--artifacts", type=Path, default=ARTIFACTS)
    parser.add_argument("--outputs", type=Path, default=OUTPUTS)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("prepare", help="Audit dan siapkan model secara offline")
    commands.add_parser("graph", help="Ekspor graph yang dikompilasi sebagai Mermaid dan PNG")
    commands.add_parser("verify", help="Smoke test Groq dengan lima agent")
    analyze = commands.add_parser("analyze", help="Jalankan analisis SD")
    analyze.add_argument("--mode", choices=("demo", "groq"), default="demo")
    analyze.add_argument("--query", required=True)
    args = parser.parse_args()

    if args.command == "graph":
        folder = args.outputs / f"graph-{uuid4().hex}"
        export_graph(folder)
        print(folder)
        return 0

    if args.command == "analyze":
        query, mode = args.query, args.mode
    else:
        query = "Analisis seluruh provinsi"
        mode = "groq" if args.command == "verify" else "demo"
    if mode == "groq" and not os.getenv("GROQ_API_KEY"):
        print("Mode Groq memerlukan GROQ_API_KEY di lingkungan atau .env.", file=sys.stderr)
        return 2
    state = invoke(query, mode, args.dataset, args.artifacts)
    folder = export_run(state, args.outputs)
    print(markdown(state))
    print(f"Artefak tersimpan di {folder}")
    return 0 if state["status"] == "completed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
