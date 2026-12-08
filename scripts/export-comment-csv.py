"""Export the game's current comment classifications and topic-to-character links."""

import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = json.loads((ROOT / "public/comment-index.json").read_text())
REVIEW = json.loads((ROOT / "data/comment-topic-review.json").read_text())
REVIEWED = set(REVIEW["topics"])
OUTPUT = ROOT / "outputs/community-comment-classification.csv"

FIELDS = [
    "comment_id",
    "source_kind",
    "source_file",
    "source_location",
    "original_id",
    "thread",
    "author",
    "date",
    "reply_to_original_id",
    "source_note",
    "comment",
    "assigned_topics",
    "related_game_characters",
    "character_topic_matches",
    "classification_method",
    "manual_review_status",
    "reviewed_topics",
    "review_notes",
    "game_use",
]
METHOD = "Automated keyword matching against topic rules derived from workbook codebook"
REVIEW_METHOD = (
    "Read against the codebook. A topic is included when the comment is about "
    "that issue, not merely because a keyword appears."
)
GAME_USE = (
    "Indexed for game retrieval. Dialogue selects up to 4 comments using "
    "character-topic overlap and question keywords; inclusion in a particular "
    "generated answer is not logged."
)


def character_matches(comment):
    matches = {
        person: [topic for topic in topics if topic in comment["topics"]]
        for person, topics in INDEX["peopleTopics"].items()
    }
    return {person: topics for person, topics in matches.items() if topics}


def csv_row(comment):
    matches = character_matches(comment)
    reviewed = comment["id"] in REVIEWED
    topics = "; ".join(comment["topics"])
    if comment["kind"] == "meeting":
        location = f"Notes paragraph {comment['row']}"
    else:
        location = f"First worksheet (comments), row {comment['row']}"
    values = [
        comment["id"],
        comment["kind"],
        comment["source"],
        location,
        comment.get("sourceId", ""),
        comment["thread"],
        comment["author"],
        comment["date"],
        comment.get("replyTo", ""),
        comment.get("note", ""),
        comment["text"],
        topics,
        "; ".join(matches),
        "; ".join(
            f"{person}: {', '.join(topics)}" for person, topics in matches.items()
        ),
        REVIEW_METHOD if reviewed else METHOD,
        "Reviewed" if reviewed else "Not manually reviewed",
        topics if reviewed else "",
        "",
        GAME_USE,
    ]
    return dict(zip(FIELDS, values))


def main():
    OUTPUT.parent.mkdir(exist_ok=True)
    with OUTPUT.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(csv_row(comment) for comment in INDEX["comments"])

    with OUTPUT.open(encoding="utf-8-sig", newline="") as file:
        rows = list(csv.DictReader(file))
    assert len(rows) == len(INDEX["comments"])
    assert all(
        row["comment"] == comment["text"]
        and row["assigned_topics"] == "; ".join(comment["topics"])
        for row, comment in zip(rows, INDEX["comments"])
    )
    print(f"Exported and verified {len(rows)} comment rows: {OUTPUT}")


if __name__ == "__main__":
    main()
