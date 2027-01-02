#!/usr/bin/env python3
"""Build catalog.json for the online songs folder. Reads only local files; uploads nothing.

    python3 scripts/make_song_catalog.py SONG_FOLDER ID_MAP.json [-o catalog.json]

SONG_FOLDER: local .show files (the same files that are in the public Drive folder).
ID_MAP.json: {"Song name" or "Song name.show": "<drive file id>"}. A song without an id is skipped and reported.
Output rows: {"id", "title", "author", "chords"}; chords is true when any lyric line has chords.
Then upload catalog.json to the Drive folder by hand.
"""
import argparse
import json
import re
import sys
import tempfile
from pathlib import Path

DRIVE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{10,120}$")


def read_show(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    show = data[1] if isinstance(data, list) and len(data) > 1 else data
    if not isinstance(show, dict) or not isinstance(show.get("slides"), dict):
        raise ValueError("not a .show file")
    return show


def has_chords(show: dict) -> bool:
    for slide in show["slides"].values():
        for item in (slide or {}).get("items") or []:
            for line in (item or {}).get("lines") or []:
                if isinstance(line, dict) and line.get("chords"):
                    return True
    return False


def build(folder: Path, id_map: dict) -> tuple[list, list]:
    rows, problems = [], []
    for path in sorted(folder.glob("*.show")):
        drive_id = id_map.get(path.stem) or id_map.get(path.name)
        if not isinstance(drive_id, str) or not DRIVE_ID_RE.match(drive_id):
            problems.append(f"{path.name}: no valid Drive id in the map")
            continue
        try:
            show = read_show(path)
        except (ValueError, OSError) as err:
            problems.append(f"{path.name}: {err}")
            continue
        meta = show.get("meta") if isinstance(show.get("meta"), dict) else {}
        author = meta.get("author") or meta.get("artist") or ""
        rows.append({"id": drive_id, "title": path.stem, "author": str(author).strip()[:200], "chords": has_chords(show)})
    return rows, problems


def self_test() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        song = {"name": "A", "meta": {"author": "Writer"}, "slides": {"s": {"items": [{"lines": [{"text": [{"value": "x"}], "chords": [{"id": "c", "pos": 0, "key": "G"}]}]}]}}}
        (d / "Amazing.show").write_text(json.dumps(["id1", song]))
        (d / "Plain.show").write_text(json.dumps({"name": "P", "slides": {"s": {"items": [{"lines": [{"text": [{"value": "y"}]}]}]}}}))
        (d / "NoId.show").write_text(json.dumps({"slides": {}}))
        (d / "Broken.show").write_text("{")
        rows, problems = build(d, {"Amazing": "A" * 20, "Plain.show": "B" * 20, "Broken": "C" * 20, "NoId": "../bad"})
        assert rows == [{"id": "A" * 20, "title": "Amazing", "author": "Writer", "chords": True}, {"id": "B" * 20, "title": "Plain", "author": "", "chords": False}], rows
        assert len(problems) == 2 and problems[0].startswith("Broken.show") and problems[1].startswith("NoId.show"), problems
    print("self-test ok")


def main() -> int:
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        return 0
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path)
    parser.add_argument("id_map", type=Path)
    parser.add_argument("-o", "--output", type=Path, default=Path("catalog.json"))
    args = parser.parse_args()

    id_map = json.loads(args.id_map.read_text(encoding="utf-8"))
    if not isinstance(id_map, dict):
        print("ID map must be a JSON object of name -> Drive id", file=sys.stderr)
        return 1
    rows, problems = build(args.folder, id_map)
    args.output.write_text(json.dumps(rows, ensure_ascii=False, indent=0) + "\n", encoding="utf-8")
    for p in problems:
        print("skipped:", p, file=sys.stderr)
    print(f"{len(rows)} songs written to {args.output} ({sum(r['chords'] for r in rows)} with chords, {len(problems)} skipped)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
