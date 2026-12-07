#!/usr/bin/env python3
"""Build the static CV page from content/site.json.

Usage:
    python scripts/build_site.py            # writes index.html in the repo root
    python scripts/build_site.py --out _site  # writes a full site into _site/ (used by the GitHub Action)

The script stops with a clear error if site.json is not valid JSON or a
required field is missing, so a bad edit never reaches the live site.
"""

import argparse
import json
import shutil
import sys
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

from jinja2 import Environment, FileSystemLoader, select_autoescape

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content" / "site.json"
TEMPLATES = ROOT / "templates"

# Fields the page cannot work without.
REQUIRED = ["name", "title", "tagline", "email", "profile", "skills", "experience", "education", "projects"]


def safe_url(value):
    """Return the link only if it is http, https or mailto; otherwise an empty string.

    This blocks javascript: and data: links even if one is typed into site.json.
    """
    if not isinstance(value, str) or not value.strip():
        return ""
    value = value.strip()
    scheme = urlparse(value).scheme.lower()
    return value if scheme in ("http", "https", "mailto") else ""


def load_content():
    try:
        data = json.loads(CONTENT.read_text(encoding="utf-8"))
    except json.JSONDecodeError as err:
        sys.exit(f"content/site.json is not valid JSON: {err}")
    missing = [key for key in REQUIRED if not data.get(key)]
    if missing:
        sys.exit(f"content/site.json is missing required fields: {', '.join(missing)}")
    return data


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", default=".", help="output folder (default: repository root)")
    args = parser.parse_args()

    data = load_content()
    today = date.today()
    data.setdefault("year", today.year)
    data.setdefault("updated", today.strftime("%B %Y"))

    env = Environment(
        loader=FileSystemLoader(TEMPLATES),
        autoescape=select_autoescape(["html", "j2"]),  # escape every {{ value }}
        trim_blocks=True,
        lstrip_blocks=True,
    )
    env.filters["url"] = safe_url
    html = env.get_template("index.html.j2").render(**data)

    out = (ROOT / args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "index.html").write_text(html, encoding="utf-8")

    # A separate output folder needs its own copy of the static files.
    if out != ROOT:
        shutil.copytree(ROOT / "assets", out / "assets", dirs_exist_ok=True)
        (out / ".nojekyll").touch()

    print(f"Built {out / 'index.html'}")


if __name__ == "__main__":
    main()
