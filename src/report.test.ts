/**
 * *Report this file*: the issue a fingerprint becomes, and the length it is held to.
 *
 * The engine decides what a fingerprint holds (`fingerprint.py`); what is
 * asserted here is that the report says all of it, and that the URL it travels
 * in stays one GitHub will open.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EngineError, UNREADABLE_FILE, UNSUPPORTED_FORMAT } from "./engine/errors.ts";
import { type Fingerprint, fingerprintOf, issue, MAX_URL, reporterOf } from "./report.ts";

/** Where a report is sent, and Captain Grid's version. Both come from the manifest, as in the extension. */
const REPORTER = reporterOf(JSON.parse(readFileSync("package.json", "utf8")));

const VERSIONS = { polars: "1.44.2", fastexcel: "0.21.0" };

const WORKBOOK: Fingerprint = {
  extension: ".xlsx",
  size: 5120,
  error: "calamine error: Xlsx error: Xml error: syntax error",
  versions: VERSIONS,
  workbook: { application: "Microsoft Excel", version: "16.0300", sheets: ["Orders", "Totals"] },
};

function parquet(columns: number): Fingerprint {
  return {
    extension: ".parquet",
    size: 1_000_000,
    error: "parquet: File out of specification: Invalid thrift: bad data",
    versions: VERSIONS,
    parquet: {
      created_by: "parquet-mr version 1.12.3",
      schema: Array.from({ length: columns }, (_, at) => [`column_${at}`, "Int64"]),
    },
  };
}

function arrow(columns: number): Fingerprint {
  return {
    extension: ".arrow",
    size: 1_000_000,
    error: "LZ4 error: ERROR_blockChecksum_invalid",
    versions: VERSIONS,
    arrow: { schema: Array.from({ length: columns }, (_, at) => [`column_${at}`, "Int64"]) },
  };
}

/** The body the URL carries, read back out of it. */
function bodyOf(url: string): string {
  return new URL(url).searchParams.get("body") ?? "";
}

describe("report this file", () => {
  test("an unreadable file's error carries its fingerprint", () => {
    const failure = new EngineError(UNREADABLE_FILE, "x.xlsx could not be read", {
      path: "/private/x.xlsx",
      fingerprint: WORKBOOK,
    });
    assert.deepEqual(fingerprintOf(failure), WORKBOOK);
  });

  test("no other error is offered as a report", () => {
    const refused = new EngineError(UNSUPPORTED_FORMAT, "x.txt is not a format", {
      fingerprint: WORKBOOK,
    });
    assert.equal(fingerprintOf(refused), undefined);
    assert.equal(fingerprintOf(new EngineError(UNREADABLE_FILE, "an older engine")), undefined);
  });

  test("an encrypted workbook is not offered as a report: the file is not Captain Grid's bug", () => {
    const failure = new EngineError(UNREADABLE_FILE, "x.xlsx could not be read: it is protected", {
      path: "/private/x.xlsx",
      encryption: "rights_management",
      fingerprint: {
        ...WORKBOOK,
        workbook: { ...WORKBOOK.workbook!, encryption: "rights_management" },
      },
    });
    assert.equal(fingerprintOf(failure), undefined);
  });

  test("a report is sent to the public repository, which every user can open", () => {
    assert.equal(REPORTER.repository, "https://github.com/gregkral/captain-grid");
  });

  test("the issue is opened on the repository's new-issue page", () => {
    const url = new URL(issue(REPORTER, WORKBOOK).url);
    assert.equal(`${url.origin}${url.pathname}`, `${REPORTER.repository}/issues/new`);
    assert.match(url.searchParams.get("title") ?? "", /\.xlsx/);
  });

  test("the report says everything the fingerprint holds", () => {
    const { body } = issue(REPORTER, WORKBOOK);
    for (const said of [
      ".xlsx",
      "5120",
      WORKBOOK.error,
      "Microsoft Excel",
      "16.0300",
      "Orders",
      "Totals",
      REPORTER.version,
      "1.44.2",
      "0.21.0",
    ]) {
      assert.ok(body.includes(said), `the report leaves out ${said}`);
    }
  });

  test("the body the URL carries is the report the user was shown", () => {
    const { url, body } = issue(REPORTER, parquet(3));
    assert.equal(bodyOf(url), body);
    assert.ok(body.includes("column_2: Int64"));
    assert.ok(body.includes("parquet-mr version 1.12.3"));
  });

  test("a csv's detection and field counts are said", () => {
    const { body } = issue(REPORTER, {
      extension: ".csv",
      size: 90,
      error: "a row has more fields than the header row has columns",
      versions: VERSIONS,
      csv: { encoding: "windows-1252", delimiter: "\t", fields: [4, 4, 5] },
    });
    assert.ok(body.includes("windows-1252"));
    assert.ok(body.includes("tab"));
    assert.ok(body.includes("4, 4, 5"));
  });

  test("what a file too broken to read would not say is said to be unknown", () => {
    const { body } = issue(REPORTER, {
      extension: ".parquet",
      size: null,
      error: "there is no file at <file>",
      versions: VERSIONS,
      parquet: { created_by: null, schema: null },
    });
    assert.ok(body.includes("unknown"));
  });

  test("a wide schema is trimmed until the URL fits, and says how much was", () => {
    const { url, body } = issue(REPORTER, parquet(5000));
    assert.ok(url.length <= MAX_URL, `${url.length} characters`);
    assert.ok(body.includes("column_0: Int64"));
    assert.match(body, /and \d+ more columns/);
    assert.ok(body.includes(parquet(1).parquet!.created_by!), "the schema goes before the rest");
  });

  test("a schema that fits is not trimmed", () => {
    const { body } = issue(REPORTER, parquet(20));
    assert.ok(body.includes("column_19: Int64"));
    assert.doesNotMatch(body, /more columns/);
  });

  test("an Arrow file says its schema, and nothing of who wrote it", () => {
    const { body } = issue(REPORTER, arrow(3));
    assert.ok(body.includes("- Extension: .arrow"));
    assert.ok(body.includes("Schema:"));
    assert.ok(body.includes("column_2: Int64"));
    assert.doesNotMatch(body, /Written by/);
  });

  test("an Arrow file's wide schema is trimmed as a parquet's is", () => {
    const { url, body } = issue(REPORTER, arrow(5000));
    assert.ok(url.length <= MAX_URL, `${url.length} characters`);
    assert.match(body, /and \d+ more columns/);
  });

  test("a report too long even without its schema is cut to fit", () => {
    const { url, body } = issue(REPORTER, { ...parquet(100), error: "e".repeat(20_000) });
    assert.ok(url.length <= MAX_URL, `${url.length} characters`);
    assert.match(body, /trimmed/);
  });
});
