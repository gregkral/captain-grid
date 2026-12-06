"""Reading the corpus into the tables the engine compares, and recording its answers.

The inputs are the exported tables in ``corpus/tables``, and the answers are the
snapshots in ``corpus/snapshots`` (ADR-0003). This module is the one place that
turns those into engine tables, so a suite can state an answer without restating
how the corpus is stored.

A cell becomes the text a reader would have handed the comparison (ADR-0017): a
JSON number becomes the digits that were written, a JSON null stays the absence
of a cell, and the two are not the same blank.

Run as a script (``make corpus-record``), it writes every snapshot again from
the engine's answer under the snapshot's session, and gives a fixture with no
snapshot a ``defaults`` one. The diff in git is what a person reviews.
"""

import json
from pathlib import Path

import polars as pl

from captain_grid_engine.compare import compare
from captain_grid_engine.profile import LITERAL, Profile, roles
from captain_grid_engine.reader import Table
from captain_grid_engine.result import CHANGED_COLUMNS, LEFT_INDEX, RIGHT_INDEX, STATUS

CORPUS = Path(__file__).parent / "corpus"
TABLES = CORPUS / "tables"
SNAPSHOTS = CORPUS / "snapshots"

SESSION_FIELDS = ("session", "keyColumns", "insigColumns")
"""The fields of a snapshot that say how its fixture is compared, kept when it is recorded."""


def snapshots() -> list[dict]:
    """Every recorded snapshot, sorted by filename, tagged with the file it came from."""
    return [
        {"file": path.name, **json.loads(path.read_text(encoding="utf-8"))}
        for path in sorted(SNAPSHOTS.glob("*.json"))
    ]


def tables(fixture_id: str) -> tuple[Table, Table]:
    """The left and right table the corpus asked its question about."""
    fixture = _fixture(fixture_id)
    return _table(fixture["left"]), _table(fixture["right"])


def verdicts(snapshot: dict, order_spine: str = "left") -> list[dict]:
    """The engine's answer for a snapshot's fixture, in the shape the snapshot records it.

    Every rule is off and the tolerance is zero, so the answer is the engine
    comparing literally: which differences a user calls unimportant is the
    profile's business, and a snapshot names its own unimportant columns.
    """
    left, right = tables(snapshot["fixture"])
    profile = Profile(
        column_roles=roles(
            key=snapshot.get("keyColumns") or (), ignored=snapshot.get("insigColumns") or ()
        ),
        rules=LITERAL,
        epsilon=0.0,
        order_spine=order_spine,
    )
    result = compare(left, right, profile)
    # A report names a column by its header text, which two columns can share
    # (``duplicate-column-names``); the engine's keys are what keep them apart.
    names = {column.key: column.name for column in result.columns}
    return (
        result.rows.lazy()
        .join(_cells(left, LEFT_INDEX, "left"), on=LEFT_INDEX, how="left", maintain_order="left")
        .join(
            _cells(right, RIGHT_INDEX, "right"), on=RIGHT_INDEX, how="left", maintain_order="left"
        )
        .select(
            pl.col(STATUS).alias("status"),
            pl.col(CHANGED_COLUMNS)
            .list.eval(pl.element().replace_strict(names, return_dtype=pl.String))
            .alias("changedColumns"),
            "left",
            "right",
        )
        .collect()
        .to_dicts()
    )


def record() -> list[Path]:
    """Write every snapshot again from the engine, and one for each fixture that has none."""
    recorded_already = snapshots()
    asked = {snapshot["fixture"] for snapshot in recorded_already}
    unasked = [
        {"file": f"{path.stem}.json", "fixture": path.stem, "session": "defaults", "keyColumns": []}
        for path in sorted(TABLES.glob("*.json"))
        if path.stem not in asked
    ]
    written = []
    for snapshot in recorded_already + unasked:
        fixture = _fixture(snapshot["fixture"])
        recorded = {
            "fixture": snapshot["fixture"],
            "title": fixture["title"],
            "question": fixture["question"],
            "format": fixture["format"],
            **{field: snapshot[field] for field in SESSION_FIELDS if field in snapshot},
            "rows": verdicts(snapshot),
        }
        path = SNAPSHOTS / snapshot["file"]
        path.write_text(json.dumps(recorded, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        written.append(path)
    return written


def _fixture(fixture_id: str) -> dict:
    return json.loads((TABLES / f"{fixture_id}.json").read_text(encoding="utf-8"))


def _cells(table: Table, index: str, name: str) -> pl.LazyFrame:
    """One side's cells as a list per row, beside the row's index in the comparison."""
    return (
        table.frame.select(pl.concat_list(pl.all()).alias(name))
        .with_row_index(index)
        .with_columns(pl.col(index).cast(pl.Int64))
    )


def _table(side: dict) -> Table:
    headers = tuple(side["columns"])
    # Positional frame names, because a fixture may name two columns the same
    # thing (``duplicate-column-names``) and a frame may not.
    frame = pl.DataFrame(
        {f"c{at}": [_text(row[at]) for row in side["rows"]] for at in range(len(headers))},
        schema={f"c{at}": pl.String for at in range(len(headers))},
    )
    return Table(frame=frame.lazy(), headers=headers)


def _text(cell: object) -> str | None:
    if cell is None or isinstance(cell, str):
        return cell
    if isinstance(cell, bool):
        return "true" if cell else "false"
    return repr(cell) if isinstance(cell, float) else str(cell)


if __name__ == "__main__":
    written = record()
    print(f"recorded {len(written)} snapshots in {SNAPSHOTS}")
