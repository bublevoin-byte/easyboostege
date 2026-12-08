#!/usr/bin/env python3
"""Build the redistributable, bounded Aisy lookup subset from WikDict SQLite."""
import argparse
import gzip
import hashlib
import html
import json
import re
import sqlite3
import unicodedata
from pathlib import Path

SOURCE_URL = "https://download.wikdict.com/dictionaries/sqlite/2/en-ru.sqlite3"
SOURCE_VERSION = "2026-06-23"
LICENSE = "CC-BY-SA-4.0"
HEADWORD = re.compile(r"[A-Za-z][A-Za-z'’-]*(?: [A-Za-z][A-Za-z'’-]*){0,3}\Z")
WIKI_LINK = re.compile(r"\[\[(?:[^\]|]*\|)?([^\]|]+)\]\]")
RUSSIAN = re.compile(r"[А-Яа-яЁё]")


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def clean_translation(raw):
    value = html.unescape(str(raw or "").strip())
    for _ in range(3):
        value = WIKI_LINK.sub(r"\1", value)
    value = unicodedata.normalize("NFC", value)
    value = value.replace("\u0301", "")
    value = " ".join(value.split())
    if (not value or len(value) > 70 or not RUSSIAN.search(value)
            or any(char in value for char in "<>[]{}") or "http" in value.lower()):
        return None
    return value


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", type=Path,
                        default=Path("shared/aisy-wikdict-en-ru-v1.json.gz"))
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    source = args.input.resolve(strict=True)
    if source.suffix.lower() != ".sqlite3" or source.stat().st_size > 200_000_000:
        raise SystemExit("Expected a bounded WikDict .sqlite3 source")
    database = sqlite3.connect("file:" + source.as_posix() + "?mode=ro", uri=True)
    try:
        if database.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise SystemExit("Source SQLite quick_check failed")
        columns = {row[1] for row in database.execute("PRAGMA table_info(simple_translation)")}
        if not {"written_rep", "trans_list", "max_score", "rel_importance"} <= columns:
            raise SystemExit("Unexpected WikDict simple_translation schema")
        words = {}
        senses = {}
        scanned = 0
        # Preserve lexical senses and case. Importance is a headword hint, not a
        # reason to discard a common low-weight verb/adjective sense.
        for headword, lexentry, sense, translations in database.execute(
            "SELECT written_rep,lexentry,sense,trans_list FROM translation WHERE is_good=1 "
            "ORDER BY written_rep, importance DESC, score DESC, lexentry, sense, trans_list"
        ):
            key = unicodedata.normalize("NFC", str(headword or "").strip())
            if len(key) > 80 or not HEADWORD.fullmatch(key):
                continue
            values = list(dict.fromkeys(filter(None, (clean_translation(part)
                for part in str(translations or "").split(" | ")))))
            if not values:
                continue
            pos = str(lexentry or "").split("__")[1:2]
            senses.setdefault(key, []).append({"pos": pos[0] if pos else "", "sense": sense or "", "values": values})
            existing = words.setdefault(key, [])
            existing.extend(value for value in values if value not in existing)
        for headword, translations, _score, importance in database.execute(
            "SELECT written_rep,trans_list,max_score,rel_importance "
            "FROM simple_translation ORDER BY written_rep COLLATE NOCASE"
        ):
            scanned += 1
            if not headword or not importance or importance < 0.1:
                continue
            key = unicodedata.normalize("NFC", str(headword).strip())
            if len(key) > 80 or not HEADWORD.fullmatch(key):
                continue
            cleaned = []
            for part in str(translations or "").split(" | "):
                value = clean_translation(part)
                if value and value.casefold() not in {item.casefold() for item in cleaned}:
                    cleaned.append(value)
            if cleaned and key not in words:
                words[key] = cleaned
        result = {
            "source": "WikDict English-Russian", "sourceVersion": SOURCE_VERSION,
            "sourceUrl": SOURCE_URL, "sourceSha256": sha256(source),
            "license": LICENSE, "formatVersion": 2,
            "filters": "case-preserved; all-good-senses; cleaned-russian-values; simple-fallback-importance>=0.1",
            "words": dict(sorted(words.items())),
            "senses": dict(sorted(senses.items())),
        }
        output = json.dumps(result, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if args.check:
            with gzip.open(args.output, "rb") as file:
                if file.read() != output:
                    raise SystemExit("WikDict output differs; rerun importer")
        else:
            args.output.parent.mkdir(parents=True, exist_ok=True)
            with args.output.open("wb") as target:
                with gzip.GzipFile(fileobj=target, mode="wb", mtime=0) as zipped:
                    zipped.write(output)
        print(f"WikDict: scanned {scanned}, imported {len(words)}, output {len(output)} bytes; "
              f"source SHA-256 {result['sourceSha256']}")
        for probe in ("book", "bank", "take off", "student", "reliable"):
            print(probe, ":", "; ".join(words.get(probe, [])))
    finally:
        database.close()


if __name__ == "__main__":
    main()
