"""Lightweight OpenAI-compatible /v1/embeddings server for Qwen3-Embedding.

Defaults to CPU (0 VRAM) on 127.0.0.1:18086 so it coexists cleanly with
PolyStrata running Qwen4 on an 8 GB GPU. Supports MRL dimension truncation
and CORS for browser userscripts and local playground.html debugging.
"""

from __future__ import annotations

import argparse
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import numpy as np


def _l2_normalize(vectors: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    norms = np.where(norms == 0.0, 1.0, norms)
    return vectors / norms


class EmbeddingRuntime:
    def __init__(self, model_name: str, device: str, max_seq_length: int) -> None:
        self.model_name = model_name
        self.device = device
        self.max_seq_length = max_seq_length
        self._lock = threading.Lock()
        self.started_at = int(time.time())

        import torch
        from sentence_transformers import SentenceTransformer

        t0 = time.perf_counter()
        print(f"[embed] Loading {model_name} on {device} ...", flush=True)
        model_kwargs = {"dtype": torch.float32} if device == "cpu" else {}
        self.model = SentenceTransformer(
            model_name,
            device=device,
            trust_remote_code=False,
            model_kwargs=model_kwargs,
        )
        self.model.max_seq_length = max_seq_length
        self.native_dim = int(self.model.get_sentence_embedding_dimension())
        print(
            f"[embed] Ready in {time.perf_counter() - t0:.2f}s (native_dim={self.native_dim}, device={device})",
            flush=True,
        )

    def encode(self, texts: list[str], dimensions: int | None = None) -> tuple[list[list[float]], int]:
        if not texts:
            return [], 0
        with self._lock:
            arr = self.model.encode(
                texts,
                batch_size=16,
                normalize_embeddings=True,
                convert_to_numpy=True,
                show_progress_bar=False,
            )
        if arr.ndim == 1:
            arr = arr.reshape(1, -1)
        arr = np.asarray(arr, dtype=np.float32)
        if dimensions is not None and 0 < dimensions < arr.shape[1]:
            arr = _l2_normalize(arr[:, :dimensions])
        approx_tokens = sum(max(1, len(t) // 2) for t in texts)
        return arr.tolist(), approx_tokens


def make_handler(runtime: EmbeddingRuntime) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:
            print(f"[embed] {self.address_string()} - {format % args}", flush=True)

        def _send_cors_headers(self) -> None:
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            self.send_header("Access-Control-Max-Age", "86400")

        def _send_json(self, status: int, payload: dict[str, Any]) -> None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self) -> None:
            self.send_response(204)
            self._send_cors_headers()
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_GET(self) -> None:
            path = self.path.split("?", 1)[0].rstrip("/") or "/"
            if path in ("/", "/health"):
                self._send_json(
                    200,
                    {
                        "status": "ok",
                        "model": runtime.model_name,
                        "device": runtime.device,
                        "native_dimensions": runtime.native_dim,
                        "max_seq_length": runtime.max_seq_length,
                    },
                )
                return
            if path in ("/v1/models", "/models"):
                self._send_json(
                    200,
                    {
                        "object": "list",
                        "data": [
                            {
                                "id": runtime.model_name,
                                "object": "model",
                                "created": runtime.started_at,
                                "owned_by": "local-qwen3-embedding",
                                "dimensions": runtime.native_dim,
                            }
                        ],
                    },
                )
                return
            self._send_json(404, {"error": {"message": f"Not found: {path}"}})

        def do_POST(self) -> None:
            path = self.path.split("?", 1)[0].rstrip("/")
            if path not in ("/v1/embeddings", "/embeddings"):
                self._send_json(404, {"error": {"message": f"Not found: {path}"}})
                return

            try:
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length) if length > 0 else b"{}"
                req = json.loads(raw.decode("utf-8"))
            except Exception as exc:
                self._send_json(400, {"error": {"message": f"Invalid JSON body: {exc}"}})
                return

            inp = req.get("input")
            if isinstance(inp, str):
                texts = [inp]
            elif isinstance(inp, list) and all(isinstance(x, str) for x in inp):
                texts = inp
            else:
                self._send_json(400, {"error": {"message": "'input' must be a string or list of strings"}})
                return

            dims_raw = req.get("dimensions")
            dimensions: int | None = None
            if dims_raw is not None:
                try:
                    dimensions = int(dims_raw)
                except (TypeError, ValueError):
                    self._send_json(400, {"error": {"message": "'dimensions' must be an integer"}})
                    return
                if dimensions < 32 or dimensions > runtime.native_dim:
                    self._send_json(
                        400,
                        {"error": {"message": f"'dimensions' must be between 32 and {runtime.native_dim}"}},
                    )
                    return

            try:
                t0 = time.perf_counter()
                vectors, approx_tokens = runtime.encode(texts, dimensions=dimensions)
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
                dim_out = len(vectors[0]) if vectors else (dimensions or runtime.native_dim)
                print(
                    f"[embed] Encoded {len(texts)} text(s) -> dim={dim_out} in {elapsed_ms:.1f}ms",
                    flush=True,
                )
            except Exception as exc:
                self._send_json(500, {"error": {"message": f"Embedding inference failed: {exc}"}})
                return

            self._send_json(
                200,
                {
                    "object": "list",
                    "data": [
                        {"object": "embedding", "index": idx, "embedding": vec}
                        for idx, vec in enumerate(vectors)
                    ],
                    "model": req.get("model") or runtime.model_name,
                    "usage": {"prompt_tokens": approx_tokens, "total_tokens": approx_tokens},
                },
            )

    return Handler


def main() -> None:
    parser = argparse.ArgumentParser(description="Local Qwen3-Embedding OpenAI-compatible server")
    parser.add_argument("--host", default=os.environ.get("EMBED_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("EMBED_PORT", "18086")))
    parser.add_argument("--model", default=os.environ.get("EMBED_MODEL", "Qwen/Qwen3-Embedding-0.6B"))
    parser.add_argument("--device", default=os.environ.get("EMBED_DEVICE", "cpu"))
    parser.add_argument("--max-seq-length", type=int, default=int(os.environ.get("EMBED_MAX_LEN", "1024")))
    args = parser.parse_args()

    cache_dir = Path(__file__).resolve().parent / ".cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("HF_HOME", str(cache_dir))
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

    runtime = EmbeddingRuntime(args.model, args.device, args.max_seq_length)
    httpd = ThreadingHTTPServer((args.host, args.port), make_handler(runtime))
    print(f"[embed] Listening on http://{args.host}:{args.port}/v1/embeddings", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n[embed] Shutting down.", flush=True)
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
