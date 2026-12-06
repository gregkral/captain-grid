"""The four-verdict pair, as two csv files on disk.

One unchanged row, one changed row, one removed and one added — the smallest
pair that exercises every status a row can have, which is why more than one
suite wants it. It lives here rather than in each of them so that a suite
asserting on a verdict and a suite asserting on a wire shape are looking at the
same four rows.

``xlsx_fixtures.py`` is the other half of this: workbooks assembled from literal
sheet XML, because what a workbook stores is not what a writer appears to write
(ADR-0014). A csv needs none of that care — the text is the file.
"""

from collections.abc import Sequence
from pathlib import Path

COLUMNS = ("id", "name", "amount")

LEFT_ROWS = [("1", "alice", "10"), ("2", "bob", "20"), ("3", "carol", "30")]
RIGHT_ROWS = [("1", "alice", "10"), ("2", "bobby", "20"), ("4", "dave", "40")]
"""One unchanged row, one changed row, one removed and one added."""


def write_csv(
    path: Path, rows: Sequence[tuple[str, ...]], columns: Sequence[str] = COLUMNS
) -> Path:
    lines = [",".join(columns), *(",".join(row) for row in rows)]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path
