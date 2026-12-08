"""Build the experts' research index, retaining stable citations across imports.

Sources:
  - Text-based research PDFs in UROP Papers/ (kind "study").
  - The officials' presentations in the public-meeting notes in info/
    (kind "meeting"). For these, a passage's page is the notes paragraph
    where it starts.
"""

import hashlib
import json
import re
import sqlite3
import unicodedata
from pathlib import Path

import fitz

from meeting_notes import INFO, MEETINGS, presentation_paragraphs

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = ROOT / "UROP Papers"
DATABASE = ROOT / "data" / "papers.sqlite"
PASSAGE_WORDS = 165


def passages(page):
    text = unicodedata.normalize("NFKC", page.get_text()).replace("\u00ad", "")
    text = re.sub(r"(?<=[a-z])-\n(?=[a-z])", "", text)
    words = " ".join(text.split()).split()
    while words:
        end = min(len(words), PASSAGE_WORDS)
        if len(words) > end:
            for i in range(end - 1, 85, -1):
                if words[i].endswith((".", "?", "!")):
                    end = i + 1
                    break
        yield " ".join(words[:end])
        words = words[end:]


def meeting_passages(meeting):
    """Return (first paragraph number, text) passages, one speaker per passage."""
    result = []
    current = None
    for number, speaker, text in presentation_paragraphs(meeting):
        words = len(text.split())
        if (
            current is None
            or speaker != current["speaker"]
            or current["words"] + words > PASSAGE_WORDS
        ):
            current = {"speaker": speaker, "start": number, "texts": [], "words": 0}
            result.append(current)
        current["texts"].append(text)
        current["words"] += words
    return [
        (
            p["start"],
            (f"{p['speaker']}: " if p["speaker"] else "") + " ".join(p["texts"]),
        )
        for p in result
    ]


def open_database():
    db = sqlite3.connect(DATABASE, timeout=60)
    db.executescript("""
        CREATE TABLE IF NOT EXISTS papers (
            id TEXT PRIMARY KEY, filename TEXT NOT NULL, title TEXT NOT NULL,
            pages INTEGER NOT NULL, active INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS passages (
            id TEXT PRIMARY KEY, paper TEXT NOT NULL REFERENCES papers(id),
            page INTEGER NOT NULL, text TEXT NOT NULL
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS paper_search USING fts5(
            text, title, tokenize='porter unicode61'
        );
    """)
    columns = {row[1] for row in db.execute("PRAGMA table_info(papers)")}
    if "kind" not in columns:
        db.execute("ALTER TABLE papers ADD COLUMN kind TEXT NOT NULL DEFAULT 'study'")
    return db


def add_source(db, key, filename, title, pages, kind, source_passages):
    """Insert a source and its (page, text) passages unless it is already stored.

    Returns the number of passages added, or None if the source was reactivated.
    """
    if db.execute(
        "UPDATE papers SET active=1, filename=? WHERE id=?", (filename, key)
    ).rowcount:
        return None
    db.execute(
        "INSERT INTO papers (id, filename, title, pages, active, kind)"
        " VALUES (?, ?, ?, ?, 1, ?)",
        (key, filename, title, pages, kind),
    )
    parts = {}
    for page, text in source_passages:
        parts[page] = parts.get(page, 0) + 1
        locator = f"{key[:16]}-{page}-{parts[page]}"
        row = db.execute(
            "INSERT INTO passages VALUES (?, ?, ?, ?)", (locator, key, page, text)
        )
        db.execute(
            "INSERT INTO paper_search(rowid,text,title) VALUES (?, ?, ?)",
            (row.lastrowid, text, title),
        )
    return sum(parts.values())


def import_pdf(db, file):
    key = hashlib.sha256(file.read_bytes()).hexdigest()
    with fitz.open(file) as doc:
        title = (doc.metadata.get("title") or file.stem).strip()
        source_passages = [
            (page.number + 1, text) for page in doc for text in passages(page)
        ]
        count = add_source(
            db, key, file.name, title, len(doc), "study", source_passages
        )
    if count == 0:
        raise ValueError(f"{file.name} has no extractable text. OCR it before import.")
    if count:
        print(f"{file.name}: {len(doc)} pages, {count} passages")


def import_meeting(db, meeting):
    if not (INFO / meeting["file"]).exists():
        print(f"Skipped {meeting['file']}: not found in info/")
        return
    source_passages = meeting_passages(meeting)
    content = json.dumps([meeting["file"], source_passages]).encode()
    key = hashlib.sha256(content).hexdigest()
    count = add_source(
        db, key, meeting["file"], meeting["title"], 0, "meeting", source_passages
    )
    if count:
        print(f"{meeting['file']}: officials' presentation, {count} passages")


def main():
    files = sorted(p for p in LIBRARY.iterdir() if p.suffix.lower() == ".pdf")
    if not files:
        raise SystemExit("No PDFs found in UROP Papers.")
    db = open_database()
    with db:
        db.execute("UPDATE papers SET active=0")
        for file in files:
            import_pdf(db, file)
        for meeting in MEETINGS:
            import_meeting(db, meeting)
    studies, pages = db.execute(
        "SELECT count(*), sum(pages) FROM papers WHERE active=1 AND kind='study'"
    ).fetchone()
    meetings = db.execute(
        "SELECT count(*) FROM papers WHERE active=1 AND kind='meeting'"
    ).fetchone()[0]
    print(f"Indexed {studies} studies ({pages} PDF pages) and {meetings} meeting notes")
    db.close()


if __name__ == "__main__":
    main()
