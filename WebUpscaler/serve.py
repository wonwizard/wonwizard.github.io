#!/usr/bin/env python3
"""
WonLab WebUpscaler — Local Static & SPA Server (Python 3 stdlib only).
Sets proper .mjs / .wasm MIME types, COOP/COEP headers, and SPA route fallback.

Usage:
    python serve.py          # serves on http://localhost:8000
    python serve.py 8080     # serves on http://localhost:8080
"""

import http.server
import os
import sys
from urllib.parse import unquote

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000


class UpscalerRequestHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".wasm": "application/wasm",
        ".onnx": "application/octet-stream",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
        ".mp4": "video/mp4",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        super().end_headers()

    def do_GET(self):
        clean_path = unquote(self.path.split("?", 1)[0]).lstrip("/")
        full_path = os.path.join(ROOT_DIR, clean_path)

        # SPA fallback for client-side routes (/process, /image-upscaler, /process-image, /about)
        if clean_path and not os.path.exists(full_path):
            _, ext = os.path.splitext(clean_path)
            if not ext:
                self.path = "/index.html"

        super().do_GET()


def main():
    if not os.path.isfile(os.path.join(ROOT_DIR, "index.html")):
        print(f"Error: 'index.html' not found in '{ROOT_DIR}'.", file=sys.stderr)
        sys.exit(1)

    server = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), UpscalerRequestHandler)
    print()
    print("  WonLab WebUpscaler is running!")
    print(f"  -> Local: http://localhost:{PORT}/")
    print("  Press Ctrl+C to stop.")
    print()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
