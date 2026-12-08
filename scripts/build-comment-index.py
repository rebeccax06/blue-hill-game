"""Rebuild public/comment-index.json from the community sources in info/.

Sources:
  - Reddit comments BHA.xlsx: one entry per comment row, plus the codebook.
  - Notes from two public meetings (.docx): one entry per paragraph of the
    public Q&A, with long paragraphs split at each new speaker. The officials'
    presentations go to the experts' research index instead (index-papers.py).

Keyword patterns are only a fallback. Reviewed topics in
data/comment-topic-review.json replace them. Standard library only.
"""

import datetime
import json
import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

from meeting_notes import INFO, MEETINGS, qa_paragraphs

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "public/comment-index.json"
REVIEW = ROOT / "data/comment-topic-review.json"

WORKBOOK = "Reddit comments BHA.xlsx"
NEW_SPEAKER = re.compile(r"\s+(?=(?:Next Qs?|Next|Q|Comment/not question):\s)")

TOPIC_PATTERNS = {
    "Bus": r"\bbus(?:es)?\b|\b28\b|\btransit\b",
    # OL and OLX are the Orange Line and a proposed Orange Line extension.
    "Rail": r"\brail\b|subway|trolley|\btrain|\borange[-\s]+lines?\b|\bOLX\b|\bOL\b",
    "Reliability": r"reliab|late|delay|slow|commut|wait|frequen",
    "Parking": r"park|loading|deliver|curb",
    "Traffic": r"traffic|congest|driv|\bcars?\b",
    "Safety": r"safe|crash|cross|speed|pedestrian",
    "Bikes": r"bik|cycl",
    "Accessibility": r"disab|wheelchair|elder|senior|accessib",
    "Displacement": r"displac|priced out|push.*out|rent|landlord|gentrif",
    "Affordability": r"afford|rent|housing|landlord",
    "Gentrification": r"gentrif|property value",
    "Trust": r"trust|promise|skeptic|mbta|\bcity\b",
    "Engagement": r"meeting|outreach|engag|consult|town hall",
    "Representation": r"represent|survey|majority|minority|community|resident",
    "Equity": r"equit|inequal|underserv|investment",
    "Race": r"\bblack\b|racis|racial",
    "Neighborhood identity": r"cultur|longtime|neighborhood|mattapan",
    "Funding": r"fund|budget|money|cost|\$",
    "Evidence": r"data|evidence|survey|statistic|ridership",
    "Urgency": r"\bnow\b|urgent|today",
    "Delay": r"delay|postpone|wait",
    "Future planning": r"future|decade|long.term",
    "Access": r"access|school|jobs?|business",
    "Media framing": r"media|article|headline|coverage",
    "Polarization": r"nimby|idiot|stupid|outsider",
    "Responsibility": r"responsib|agency|agencies|state",
}

# Topics for the original residents. Other characters get topics that match
# their role and guidance in public/content.json.
PEOPLE_TOPICS = {
    "Malik": ["Bus", "Reliability", "Access"],
    "Simone": ["Bus", "Reliability", "Access", "Engagement"],
    "Denise": ["Parking", "Accessibility"],
    "Marisol": ["Parking", "Access", "Funding"],
    "Angela": ["Traffic", "Parking", "Access"],
    "Gloria": [
        "Displacement",
        "Affordability",
        "Gentrification",
        "Neighborhood identity",
    ],
    "Raymond": ["Trust", "Engagement", "Responsibility", "Evidence"],
    "Tiana": ["Safety", "Bus", "Access"],
}


def topics_for(text):
    return [
        topic
        for topic, pattern in TOPIC_PATTERNS.items()
        if re.search(pattern, text, re.I)
    ]


def load_review():
    review = json.loads(REVIEW.read_text())
    topics = review.get("topics")
    if not isinstance(topics, dict):
        raise SystemExit(f"{REVIEW.name} needs a topics object.")
    return topics


def apply_review(comments, codebook):
    """Use the reading in comment-topic-review.json, in codebook order."""
    reviews = load_review()
    allowed = [item["code"] for item in codebook]
    known = set(allowed)
    reviewed = 0
    for comment in comments:
        chosen = reviews.get(comment["id"])
        if chosen is None:
            print(f"No reviewed topics for {comment['id']}; using keyword suggestions.")
            continue
        unknown = [topic for topic in chosen if topic not in known]
        if unknown:
            raise SystemExit(
                f"{comment['id']} has topics that are not in the codebook: "
                + ", ".join(unknown)
            )
        comment["topics"] = [topic for topic in allowed if topic in chosen]
        reviewed += 1
    unused = sorted(set(reviews) - {comment["id"] for comment in comments})
    if unused:
        print("Review entries not in this index: " + ", ".join(unused))
    return reviewed


def read_workbook(path):
    """Return the comment rows and the codebook rows of the Reddit workbook."""
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(path) as workbook:
        shared = ET.fromstring(workbook.read("xl/sharedStrings.xml"))
        strings = ["".join(item.itertext()) for item in shared.findall("m:si", ns)]

        def rows(sheet):
            xml = ET.fromstring(workbook.read(f"xl/worksheets/sheet{sheet}.xml"))
            result = []
            for row in xml.findall(".//m:row", ns):
                cells = {}
                for cell in row:
                    value = cell.find("m:v", ns)
                    text = value.text if value is not None else ""
                    if cell.get("t") == "s":
                        text = strings[int(text)]
                    column = re.sub(r"\d", "", cell.get("r"))
                    cells[column] = text
                result.append((int(row.get("r")), cells))
            return result

        return rows(1), rows(2)


def reddit_comments(rows):
    comments = []
    thread = ""
    for row, cells in rows[1:]:
        thread = cells.get("A") or thread
        text = cells.get("C", "").strip()
        if not text:
            continue
        parent = re.search(r"reply to\s*(?:id\s*)?(\d+)", cells.get("F", ""), re.I)
        date = None
        if cells.get("E"):
            excel_epoch = datetime.date(1899, 12, 30)
            date = (
                excel_epoch + datetime.timedelta(days=float(cells["E"]))
            ).isoformat()
        comments.append(
            {
                "id": f"reddit-{row}",
                "sourceId": cells.get("B"),
                "row": row,
                "thread": thread,
                "text": text,
                "author": cells.get("D", ""),
                "date": date,
                "note": cells.get("F", ""),
                "replyTo": parent.group(1) if parent else None,
                "topics": topics_for(text),
                "kind": "reddit",
                "source": WORKBOOK,
            }
        )
    return comments


def meeting_comments(meeting):
    comments = []
    for number, text in qa_paragraphs(meeting):
        parts = NEW_SPEAKER.split(text)
        for index, part in enumerate(parts, start=1):
            if len(part) < 20:
                continue
            suffix = f"-{index}" if len(parts) > 1 else ""
            comments.append(
                {
                    "id": f"{meeting['id']}-p{number}{suffix}",
                    "row": number,
                    "thread": meeting["thread"],
                    "text": part,
                    "author": f"Notes by {meeting['noteTaker']}",
                    "date": meeting["date"],
                    "topics": topics_for(part),
                    "kind": "meeting",
                    "source": meeting["file"],
                }
            )
    return comments


def people_topics():
    people = dict(PEOPLE_TOPICS)
    content = json.loads((ROOT / "public/content.json").read_text())
    for person in content["people"] + content["experts"]:
        if person["name"] not in people:
            people[person["name"]] = topics_for(
                person["role"] + " " + person["guidance"]
            )
    return people


def main():
    comment_rows, codebook_rows = read_workbook(INFO / WORKBOOK)
    codebook = [
        {"code": cells.get("B"), "definition": cells.get("C")}
        for _, cells in codebook_rows[1:]
        if cells.get("B")
    ]
    reddit = reddit_comments(comment_rows)
    meetings = [comment for m in MEETINGS for comment in meeting_comments(m)]
    comments = reddit + meetings
    reviewed = apply_review(comments, codebook)
    index = {
        "sources": [WORKBOOK] + [meeting["file"] for meeting in MEETINGS],
        "method": (
            "Reddit comments and the public Q&A at two meetings in September 2026. "
            "Meeting entries are note-takers’ summaries of what was said, not transcripts. "
            "Each comment was read against the codebook: a topic is included when the "
            "comment is about that issue, not merely because a keyword appears. "
            "Topics are not a representative survey. Characters are fictional and are "
            "not the commenters or speakers."
        ),
        "codebook": codebook,
        "peopleTopics": people_topics(),
        "comments": comments,
    }
    OUTPUT.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n")
    threads = {comment["thread"] for comment in reddit}
    print(f"Indexed {len(reddit)} Reddit comments across {len(threads)} threads.")
    print(
        f"Indexed {len(meetings)} meeting-notes entries from {len(MEETINGS)} meetings."
    )
    print(f"Applied reviewed topics to {reviewed} of {len(comments)} comments.")


if __name__ == "__main__":
    main()
