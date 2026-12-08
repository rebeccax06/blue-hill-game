"""Read the public-meeting notes in info/ for the comment and research indexes.

Each meeting's notes have two parts. The officials' presentation describes the
project and is indexed for the experts. The public Q&A records community views
and is indexed as community comments.
"""

import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

INFO = Path(__file__).resolve().parent.parent / "info"

MEETINGS = [
    {
        "file": "BHA town meeting_CZ.docx",
        "id": "meeting-2026-09-10",
        "title": "Sept 10, 2026 community meeting notes",
        "thread": "Community meeting at Morning Star Baptist Church",
        "date": "2026-09-10",
        "noteTaker": "CZ",
        "qaStart": "Here come the questions",
    },
    {
        "file": "BHA Town Hall Notes_RS (1).docx",
        "id": "meeting-2026-09-30",
        "title": "Sept 30, 2026 town hall notes",
        "thread": "Town hall at the Albert D. Holland School of Technology",
        "date": "2026-09-30",
        "noteTaker": "RS",
        "qaStart": "Q&As",
    },
]

# The note-takers' own commentary is not something said at the meeting.
NOTE_TAKER_PARAGRAPH = re.compile(r"^(Another )?CZ\b")
NOTE_TAKER_ASIDES = [
    re.compile(r"\s*\((Another )?CZ\b[^()]*\)"),
    re.compile(r"\s*\(Interesting because [^()]*\)"),
    re.compile(r"\s*\(didn’t say much about [^()]*\)"),
]


def docx_paragraphs(path):
    """Yield (paragraph number, is list item, text) for each Word paragraph."""
    w = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    with zipfile.ZipFile(path) as document:
        body = ET.fromstring(document.read("word/document.xml"))
    for number, paragraph in enumerate(body.iter(w + "p"), start=1):
        text = "".join(node.text or "" for node in paragraph.iter(w + "t"))
        is_list_item = paragraph.find(f"{w}pPr/{w}numPr") is not None
        yield number, is_list_item, " ".join(text.split())


def without_note_taker_asides(text):
    for aside in NOTE_TAKER_ASIDES:
        text = aside.sub("", text)
    return text.strip()


def presentation_paragraphs(meeting):
    """Yield (paragraph number, speaker, text) for notes before the public Q&A.

    In these notes, short lines that are not list items name who spoke next.
    """
    speaker = None
    started = False
    for number, is_list_item, text in docx_paragraphs(INFO / meeting["file"]):
        if text.startswith(meeting["qaStart"]):
            return
        if not text or NOTE_TAKER_PARAGRAPH.match(text):
            continue
        text = without_note_taker_asides(text)
        if is_list_item:
            started = True
            yield number, speaker, text
        elif started and len(text) <= 100:
            heading = text.rstrip(":. ")
            speaker = re.sub(r"\s*\([^()]*\)$", "", heading)


def qa_paragraphs(meeting):
    """Yield (paragraph number, text) for the public Q&A."""
    in_qa = False
    for number, is_list_item, text in docx_paragraphs(INFO / meeting["file"]):
        if text.startswith(meeting["qaStart"]):
            in_qa = True
        elif in_qa and is_list_item and not NOTE_TAKER_PARAGRAPH.match(text):
            yield number, without_note_taker_asides(text)
