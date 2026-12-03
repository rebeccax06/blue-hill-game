"""Import text-based research PDFs, retaining stable citations across imports."""
import hashlib
import re
import sqlite3
import unicodedata
from pathlib import Path

import fitz

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = ROOT / "UROP Papers"
DATABASE = ROOT / "data" / "papers.sqlite"


def passages(page):
    text = unicodedata.normalize("NFKC", page.get_text()).replace("\u00ad", "")
    text = re.sub(r"(?<=[a-z])-\n(?=[a-z])", "", text)
    words = " ".join(text.split()).split()
    while words:
        end = min(len(words), 165)
        if len(words) > end:
            for i in range(end - 1, 85, -1):
                if words[i].endswith((".", "?", "!")):
                    end = i + 1
                    break
        yield " ".join(words[:end])
        words = words[end:]


def main():
    files = sorted(p for p in LIBRARY.iterdir() if p.suffix.lower() == ".pdf")
    if not files:
        raise SystemExit("No PDFs found in UROP Papers.")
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
    with db:
        db.execute("UPDATE papers SET active=0")
        for file in files:
            key = hashlib.sha256(file.read_bytes()).hexdigest()
            if db.execute("UPDATE papers SET active=1, filename=? WHERE id=?",
                          (file.name, key)).rowcount:
                continue
            with fitz.open(file) as doc:
                title = (doc.metadata.get("title") or file.stem).strip()
                db.execute("INSERT INTO papers VALUES (?, ?, ?, ?, 1)",
                           (key, file.name, title, len(doc)))
                count = 0
                for page in doc:
                    for part, text in enumerate(passages(page), start=1):
                        locator = f"{key[:16]}-{page.number + 1}-{part}"
                        row = db.execute("INSERT INTO passages VALUES (?, ?, ?, ?)",
                                         (locator, key, page.number + 1, text))
                        db.execute("INSERT INTO paper_search(rowid,text,title) VALUES (?, ?, ?)",
                                   (row.lastrowid, text, title))
                        count += 1
                if not count:
                    raise ValueError(f"{file.name} has no extractable text. OCR it before import.")
                print(f"{file.name}: {len(doc)} pages, {count} passages")
    print("Indexed %d documents, %d PDF pages" %
          db.execute("SELECT count(*), sum(pages) FROM papers WHERE active=1").fetchone())
    db.close()


if __name__ == "__main__":
    main()
