"""Write a benchmark pair: a base table `a` and a near copy `b`, as CSV, parquet or xlsx.

`a` is an `id` key and then int, float, text, date and bool columns in turn,
each drawn to have as many distinct values as its type allows, with a sprinkle
of nulls. `b` is `a` with a few columns dropped, a few new ones put in among the
rest, a few rows removed, a few new rows put in among the rest, and a set number
of cells changed - spread over distinct rows and over every column type.
`changes.csv` lists each changed cell, its value in `a` and its value in `b`,
and `orphans.csv` each row only one side has, so a comparison's result can be
checked against them.

Both sides are drawn from one run of ids, 1..rows + added rows: `a` leaves out
the rows `b` adds and `b` the rows it removes, so the orphans fall among the
other rows rather than at the end, and a row both sides have is the same row.

The table is generated a chunk of rows at a time into parquet parts, and each
format is streamed out of those parts, so memory stays at a chunk however many
rows are asked for. The same seed writes the same files.

    uv run python scripts/bench_data.py                             # 10,000,000 x 100
    uv run python scripts/bench_data.py --rows 1000000 --formats csv,parquet,xlsx
    make bench-data ROWS=1000000 COLUMNS=50 CHANGES=200
"""

import argparse
import shutil
import sys
import time
from collections.abc import Callable
from datetime import date
from pathlib import Path

import numpy as np
import polars as pl

KINDS = ("int", "float", "text", "date", "bool")
FORMATS = ("csv", "parquet", "xlsx")
EXCEL_ROWS = 1_048_576
"""A worksheet's row limit, the header row included."""
EXCEL_COLUMNS = 16_384

# Text is built from these pieces. A few carry what a CSV writer has to quote or
# escape, and a few are not ASCII, so both turn up across the table.
SYLLABLES = pl.Series(
    [
        *("ka", "lo", "mi", "ne", "ru", "sa", "to", "vi", "ze", "po", "qua", "xen"),
        *("bri", "dor", "fen", "gal", "hux", "jor", "lim", "mor", "nax", "pel"),
        *("ré", "ñu", "zø", "über", "東京", "данные", "ß", "ça"),
        *("a,b", 'say "hi"', "semi;colon", "tab\tbed", "  pad  "),
    ]
)

# The span a worksheet can hold, and so every date any of the three formats can.
DAY_FIRST = (date(1900, 1, 1) - date(1970, 1, 1)).days
DAY_LAST = (date(9999, 12, 31) - date(1970, 1, 1)).days


def column_names(columns: int) -> list[tuple[str, str]]:
    """`a`'s columns as (name, kind): the `id` key, then the kinds in turn."""
    if columns < 2:
        raise SystemExit("--columns must be at least 2: the id and one more")
    kinds = [KINDS[i % len(KINDS)] for i in range(columns - 1)]
    return [("id", "id")] + [(f"{kind}_{i + 1:03}", kind) for i, kind in enumerate(kinds)]


def generate(kind: str, n: int, rng: np.random.Generator) -> pl.Series:
    """`n` values of one kind, as varied as the kind allows."""
    match kind:
        case "int":
            # Every width from one digit to eighteen, both signs, most of them wide:
            # a narrow width has few values to give, so few rows are spent on it.
            wide = rng.integers(-(10**18), 10**18, n, dtype=np.int64)
            shift = np.minimum(rng.geometric(0.3, n) - 1, 17)
            return pl.Series(wide // 10**shift)
        case "float":
            # Nine significant digits at any of ten scales: rounding a value to a
            # fixed number of places would give the small ones few values to have.
            digits = rng.integers(-(10**9), 10**9, n, dtype=np.int64)
            return pl.Series(digits / 10.0 ** rng.integers(0, 10, n))
        case "text":
            pick = len(SYLLABLES)
            parts = pl.DataFrame(
                {
                    "a": SYLLABLES.gather(rng.integers(0, pick, n)),
                    "b": SYLLABLES.gather(rng.integers(0, pick, n)),
                    "c": SYLLABLES.gather(rng.integers(0, pick, n)),
                    "d": rng.integers(0, 10**9, n),
                    "long": rng.random(n) < 0.3,
                }
            )
            return parts.select(
                pl.when(pl.col("long"))
                .then(pl.concat_str("a", "b", pl.lit(" "), "c", pl.lit(" #"), "d"))
                .otherwise(pl.concat_str("a", "c", pl.lit("-"), "d"))
            ).to_series()
        case "date":
            return pl.Series(rng.integers(DAY_FIRST, DAY_LAST + 1, n, dtype=np.int32)).cast(pl.Date)
        case "bool":
            return pl.Series(rng.random(n) < 0.5)
    raise ValueError(kind)


def changed(kind: str, name: str) -> pl.Expr:
    """What a changed cell holds in `b`: never what it held in `a`, a null included.

    A number changes in its first digits, because a comparison reads it to fifteen
    significant digits (ADR-0006): `+ 1` on an eighteen-digit int is not a change there."""
    col = pl.col(name)
    match kind:
        case "int":
            return pl.when(col == 0).then(1).otherwise(-col).fill_null(1)
        case "float":
            return pl.when(col == 0).then(1.5).otherwise(col * 2).fill_null(1.5)
        case "text":
            return (col + " (edited)").fill_null("edited")
        case "date":
            return col.dt.offset_by("1d").fill_null(date(2000, 1, 1))
        case "bool":
            return col.not_().fill_null(True)
    raise ValueError(kind)


def plan_b(
    a_columns: list[tuple[str, str]], dropped: int, added: int, seed: int
) -> list[tuple[str, str]]:
    """`b`'s columns: `a`'s less `dropped` of them, with `added` new ones spread among them."""
    rng = np.random.default_rng([seed, 1])
    body = a_columns[1:]
    if dropped >= len(body):
        raise SystemExit(f"--dropped {dropped} would leave b no columns besides id")
    # Spread over the table, so each kind loses one before any loses two.
    gone = set(np.linspace(0, len(body) - 1, dropped, dtype=int).tolist()) if dropped else set()
    kept = [c for i, c in enumerate(body) if i not in gone]
    for i in range(added):
        kind = KINDS[i % len(KINDS)]
        at = int(rng.integers(0, len(kept) + 1))
        kept.insert(at, (f"new_{kind}_{i + 1:03}", kind))
    return [a_columns[0], *kept]


def plan_rows(
    rows: int, removed: int, added: int, changes: int, seed: int
) -> tuple[pl.Series, pl.Series, np.ndarray]:
    """The ids `b` removes, the ids it adds, and the ids of the rows it changes.

    One draw over the run of ids, so the three never share a row: a changed row
    is one both sides have.
    """
    if removed > rows:
        raise SystemExit(f"--removed-rows {removed} is more than a's {rows:,} rows")
    changes = min(changes, rows - removed)
    rng = np.random.default_rng([seed, 3])
    ids = rng.choice(rows + added, removed + added + changes, replace=False) + 1
    return (
        pl.Series("id", np.sort(ids[added : added + removed]), dtype=pl.Int64),
        pl.Series("id", np.sort(ids[:added]), dtype=pl.Int64),
        np.sort(ids[added + removed :]),
    )


def plan_changes(ids: np.ndarray, b_columns: list[tuple[str, str]], seed: int) -> pl.DataFrame:
    """The cells `b` changes: one per row in `ids`, the columns shuffled and dealt in turn."""
    candidates = [c for c in b_columns[1:] if not c[0].startswith("new_")]
    changes = len(ids)
    if changes and not candidates:
        raise SystemExit("b keeps no column of a's to change")
    rng = np.random.default_rng([seed, 2])
    # Kinds in turn, so a hundred changes reach every kind about equally.
    by_kind = {k: [c for c in candidates if c[1] == k] for k in KINDS}
    for group in by_kind.values():
        rng.shuffle(group)
    # A kind b kept none of draws from any column b kept.
    order = []
    for i in range(changes):
        group = by_kind[KINDS[i % len(KINDS)]] or candidates
        order.append(group[i // len(KINDS) % len(group)])
    rng.shuffle(order)
    return pl.DataFrame(
        {
            "id": ids,
            "column": [name for name, _ in order],
            "kind": [kind for _, kind in order],
        },
        schema={"id": pl.Int64, "column": pl.String, "kind": pl.String},
    )


def chunk_of(
    start: int,
    n: int,
    columns: list[tuple[str, str]],
    index: dict[str, int],
    null_rate: float,
    seed: int,
) -> pl.DataFrame:
    """Rows `start`..`start + n` of `columns`, each column seeded by its own name.

    A column seeds from its place in `index`, not its place in the frame, so a
    column `a` and `b` share is the same values in both.
    """
    data: dict[str, pl.Series] = {}
    for name, kind in columns:
        if kind == "id":
            data[name] = pl.int_range(start + 1, start + n + 1, eager=True)
            continue
        rng = np.random.default_rng([seed, 0, index[name], start])
        values = generate(kind, n, rng)
        nulls = pl.Series(rng.random(n) < null_rate)
        data[name] = pl.select(pl.when(nulls).then(None).otherwise(values)).to_series()
    return pl.DataFrame(data)


def write_parts(
    directory: Path,
    rows: int,
    chunk_rows: int,
    make: Callable[[int, int], pl.DataFrame],
    label: str,
) -> None:
    """Every chunk of a table as a numbered parquet part."""
    directory.mkdir(parents=True)
    chunks = range(0, rows, chunk_rows)
    for i, start in enumerate(chunks):
        n = min(chunk_rows, rows - start)
        make(start, n).write_parquet(directory / f"part-{i:06}.parquet", statistics=False)
        print(f"\r  {label}: {min(start + n, rows):,} / {rows:,} ids", end="", flush=True)
    print()


def export(parts: Path, out: Path, stem: str, formats: list[str]) -> None:
    """Stream a table's parts into each asked-for format."""
    scan = pl.scan_parquet(parts / "*.parquet")
    for fmt in formats:
        target = out / f"{stem}.{fmt}"
        began = time.perf_counter()
        match fmt:
            case "parquet":
                scan.sink_parquet(target)
            case "csv":
                scan.sink_csv(target)
            case "xlsx":
                scan.collect().write_excel(target, worksheet=stem, autofit=False)
        size = target.stat().st_size / 2**20
        print(f"  wrote {target} ({size:,.1f} MiB, {time.perf_counter() - began:.1f}s)")


def write_changes(parts: Path, out: Path, edits: pl.DataFrame) -> None:
    """`changes.csv`: each changed cell's id, column, kind, and its value in a and in b."""
    if edits.is_empty():
        return
    ids = edits["id"]
    sides = {}
    for stem in ("a", "b"):
        sides[stem] = (
            pl.scan_parquet(parts / stem / "*.parquet")
            .filter(pl.col("id").is_in(ids.implode()))
            .select("id", *[pl.col(c).cast(pl.String) for c in edits["column"].unique()])
            .unpivot(index="id", variable_name="column", value_name=stem)
            .collect()
        )
    table = edits.join(sides["a"], on=["id", "column"]).join(sides["b"], on=["id", "column"])
    table.sort("id").write_csv(out / "changes.csv")
    print(f"  wrote {out / 'changes.csv'} ({len(table)} changed cells)")


def write_orphans(out: Path, removed: pl.Series, added: pl.Series) -> None:
    """`orphans.csv`: each row only one side has, by id, as `removed` from a or `added` in b."""
    table = pl.concat(
        [
            removed.to_frame().with_columns(status=pl.lit("removed")),
            added.to_frame().with_columns(status=pl.lit("added")),
        ]
    )
    if table.is_empty():
        return
    table.sort("id").write_csv(out / "orphans.csv")
    print(f"  wrote {out / 'orphans.csv'} ({len(removed)} removed, {len(added)} added rows)")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--rows", type=int, default=10_000_000)
    parser.add_argument("--columns", type=int, default=100, help="a's columns, id included")
    parser.add_argument("--dropped", type=int, default=3, help="a's columns b leaves out")
    parser.add_argument("--added", type=int, default=3, help="new columns b puts in")
    parser.add_argument("--removed-rows", type=int, default=3, help="a's rows b leaves out")
    parser.add_argument("--added-rows", type=int, default=3, help="new rows b puts in")
    parser.add_argument("--changes", type=int, default=100, help="cells b changes")
    parser.add_argument("--null-rate", type=float, default=0.01)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--chunk-rows", type=int, default=250_000)
    parser.add_argument(
        "--formats", default="csv,parquet", help=f"comma-separated, of {', '.join(FORMATS)}"
    )
    parser.add_argument("--out", type=Path, default=Path("tmp/bench"))
    args = parser.parse_args(argv)

    formats = [f.strip() for f in args.formats.split(",") if f.strip()]
    if unknown := sorted(set(formats) - set(FORMATS)):
        raise SystemExit(f"unknown format {', '.join(unknown)}: pick from {', '.join(FORMATS)}")
    if args.rows < 1:
        raise SystemExit("--rows must be at least 1")
    if args.removed_rows < 0 or args.added_rows < 0:
        raise SystemExit("--removed-rows and --added-rows cannot be negative")

    a_columns = column_names(args.columns)
    b_columns = plan_b(a_columns, args.dropped, args.added, args.seed)
    b_rows = args.rows - args.removed_rows + args.added_rows
    if "xlsx" in formats and (
        max(args.rows, b_rows) + 1 > EXCEL_ROWS
        or max(len(a_columns), len(b_columns)) > EXCEL_COLUMNS
    ):
        raise SystemExit(
            f"xlsx holds at most {EXCEL_ROWS - 1:,} rows and {EXCEL_COLUMNS:,} columns; "
            "ask for fewer, or leave xlsx out of --formats"
        )
    index = {name: i for i, (name, _) in enumerate(a_columns + b_columns)}
    removed, added, changed_ids = plan_rows(
        args.rows, args.removed_rows, args.added_rows, args.changes, args.seed
    )
    edits = plan_changes(changed_ids, b_columns, args.seed)
    kinds = dict(b_columns)
    ids = args.rows + args.added_rows

    def make_a(start: int, n: int) -> pl.DataFrame:
        frame = chunk_of(start, n, a_columns, index, args.null_rate, args.seed)
        return frame.filter(~pl.col("id").is_in(added.implode()))

    def make_b(start: int, n: int) -> pl.DataFrame:
        frame = chunk_of(start, n, b_columns, index, args.null_rate, args.seed)
        frame = frame.filter(~pl.col("id").is_in(removed.implode()))
        here = edits.filter(pl.col("id").is_between(start + 1, start + n))
        if here.is_empty():
            return frame
        for name, ids in here.group_by("column").agg("id").iter_rows():
            frame = frame.with_columns(
                pl.when(pl.col("id").is_in(ids))
                .then(changed(kinds[name], name))
                .otherwise(pl.col(name))
                .alias(name)
            )
        return frame

    out: Path = args.out
    out.mkdir(parents=True, exist_ok=True)
    parts = out / ".parts"
    shutil.rmtree(parts, ignore_errors=True)
    print(
        f"a: {args.rows:,} rows x {len(a_columns)} columns; "
        f"b: {b_rows:,} rows ({len(removed)} removed, {len(added)} added) x "
        f"{len(b_columns)} columns ({args.dropped} dropped, {args.added} added), "
        f"{len(edits)} cells changed"
    )
    try:
        for stem, make in (("a", make_a), ("b", make_b)):
            write_parts(parts / stem, ids, args.chunk_rows, make, stem)
            export(parts / stem, out, stem, formats)
        write_changes(parts, out, edits)
        write_orphans(out, removed, added)
    finally:
        shutil.rmtree(parts, ignore_errors=True)


if __name__ == "__main__":
    main(sys.argv[1:])
