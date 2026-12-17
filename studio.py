#!/usr/bin/env python3
"""
Art Studio: make a post's opening art with a live preview, then save it
straight into the post's folder on the website.

    python studio.py                          # looks for the website next to this folder, or ~/Desktop/website
    python studio.py --site ~/Desktop/website # or say where it is

Opens http://localhost:8765 in your browser. Stop it with Ctrl+C.
It only listens on your own computer.
"""

import argparse
import http.server
import json
import pathlib
import re
import socketserver
import sys
import threading
import webbrowser
from urllib.parse import parse_qs, urlparse

HERE = pathlib.Path(__file__).resolve().parent
STUDIO = HERE / "studio"
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,80}$")
MAX_BYTES = 2_000_000


def find_site(arg):
    candidates = [pathlib.Path(arg).expanduser()] if arg else [
        HERE.parent / "website",
        pathlib.Path.home() / "Desktop" / "website",
        HERE.parent,
    ]
    for c in candidates:
        if (c / "posts").is_dir() and (c / "package.json").is_file():
            return c.resolve()
    return None


def post_title(index: pathlib.Path):
    try:
        text = index.read_text(encoding="utf-8")
    except OSError:
        return None
    m = re.search(r"^title:\s*(.+)$", text, re.M)
    return m.group(1).strip().strip("\"'") if m else None


class Handler(http.server.SimpleHTTPRequestHandler):
    site = None

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(STUDIO), **kw)

    def log_message(self, fmt, *args):  # keep the terminal quiet
        pass

    def send_json(self, obj, status=200):
        body = json.dumps(obj).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def post_dir(self, query):
        slug = (parse_qs(query).get("post") or [""])[0]
        if not self.site or not SLUG.match(slug):
            return None
        d = (self.site / "posts" / slug).resolve()
        if d.parent != (self.site / "posts").resolve() or not d.is_dir():
            return None
        return d

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/api/posts":
            posts = []
            if self.site:
                for d in sorted((self.site / "posts").iterdir()):
                    index = next((d / f for f in ("index.mdx", "index.md") if (d / f).is_file()), None)
                    if d.is_dir() and index and SLUG.match(d.name):
                        posts.append({"slug": d.name, "title": post_title(index) or d.name,
                                      "hasArt": (d / "art.json").is_file()})
            name = None
            cfg = self.site / "site.config.ts" if self.site else None
            if cfg and cfg.is_file():
                m = re.search(r"NAME\s*=\s*['\"]([^'\"]+)['\"]", cfg.read_text(encoding="utf-8"))
                name = m.group(1) if m else None
            return self.send_json({"site": str(self.site) if self.site else None, "posts": posts, "name": name})
        if url.path == "/api/art":
            d = self.post_dir(url.query)
            f = d / "art.json" if d else None
            if not f or not f.is_file():
                return self.send_json({"error": "no art.json in that post"}, 404)
            return self.send_json(json.loads(f.read_text()))
        return super().do_GET()

    def do_POST(self):
        url = urlparse(self.path)
        if url.path != "/api/save":
            return self.send_json({"error": "not found"}, 404)
        d = self.post_dir(url.query)
        if not d:
            return self.send_json({"error": "unknown post"}, 400)
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_BYTES:
            return self.send_json({"error": "bad size"}, 400)
        try:
            art = json.loads(self.rfile.read(n))
            ok = (art.get("format") == "ascii-art" and art.get("version") == 1
                  and isinstance(art.get("width"), int) and isinstance(art.get("height"), int)
                  and isinstance(art.get("density"), str))
        except (ValueError, AttributeError):
            ok = False
        if not ok:
            return self.send_json({"error": "not a valid art.json"}, 400)
        (d / "art.json").write_text(json.dumps(art, separators=(",", ":")))
        return self.send_json({"saved": str((d / "art.json").relative_to(self.site))})


def main():
    p = argparse.ArgumentParser(description="Art Studio")
    p.add_argument("--site", help="path to the website folder (the one with posts/)")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--no-open", action="store_true", help="don't open the browser")
    a = p.parse_args()

    Handler.site = find_site(a.site)
    socketserver.TCPServer.allow_reuse_address = True
    try:
        server = socketserver.ThreadingTCPServer(("127.0.0.1", a.port), Handler)
    except OSError:
        sys.exit(f"Port {a.port} is busy. Is the studio already running? Or try --port {a.port + 1}")

    url = f"http://localhost:{a.port}"
    print(f"\n  Art Studio:  {url}")
    if Handler.site:
        print(f"  Website:     {Handler.site}  (Save puts art.json into a post there)")
    else:
        print("  Website:     not found. Use --site PATH to save straight into posts; Download still works.")
    print("  Stop with Ctrl+C\n")
    if not a.no_open:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")


if __name__ == "__main__":
    main()
