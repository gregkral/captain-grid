import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  ENVIRONMENT,
  EngineError,
  INTERNAL,
  SHEET_NOT_FOUND,
  UNREADABLE_FILE,
  UNSUPPORTED_FORMAT,
} from "./engine/errors.ts";
import { untrustedFolder } from "./engine/environment.ts";
import { explain } from "./explain.ts";

const FINGERPRINT = { extension: ".xlsx", size: 2_048, error: "zip", versions: {} };

/** A workbook calamine could not open, as the engine says it. */
function damaged(path = "/home/me/data/broken.xlsx", fingerprint: object = FINGERPRINT) {
  const reason = `calamine error: Xlsx error: Zip error: invalid Zip archive: Could not find EOCD (${path})`;
  return new EngineError(UNREADABLE_FILE, `broken.xlsx could not be read: ${reason}`, {
    path,
    reason,
    fingerprint,
  });
}

function actions(explained: { remedies: { action: string }[] }): string[] {
  return explained.remedies.map((remedy) => remedy.action);
}

describe("a folder that is not trusted", () => {
  const failure = untrustedFolder();
  const card = {
    headline: "This folder is not trusted",
    advice:
      "Captain Grid does not read files in a folder that is not trusted. Trust the folder, and the file opens.",
    details: "",
    remedies: [
      { action: "trust", label: "Trust Folder…" },
      { action: "log", label: "Show Log" },
    ],
  };

  test("gives a viewer the notice, with Trust Folder… and Show Log and no other remedy", () => {
    assert.deepEqual(explain(failure, { name: "orders.parquet" }), card);
  });

  test("gives a comparison the same notice", () => {
    assert.deepEqual(explain(failure, { paths: { left: "/a.csv", right: "/b.csv" } }), card);
  });
});

describe("a file the reader could not make sense of", () => {
  test("says in plain words that it is damaged, and never the reader's own text", () => {
    const explained = explain(damaged(), {});
    assert.equal(explained.headline, "broken.xlsx is damaged, or is not really a workbook");
    assert.doesNotMatch(explained.headline + explained.advice, /calamine|Zip|\/home/);
  });

  test("keeps the reader's own text for Details", () => {
    assert.match(explain(damaged(), {}).details, /^calamine error: Xlsx error/);
  });

  test("says what to try", () => {
    assert.match(explain(damaged(), {}).advice, /save a fresh copy/);
  });

  test("offers Retry, Report this file and Show Log, Retry first", () => {
    assert.deepEqual(actions(explain(damaged(), {})), ["retry", "report", "log"]);
  });

  test("offers no report where the engine could not fingerprint it", () => {
    const failure = damaged();
    delete failure.data.fingerprint;
    assert.deepEqual(actions(explain(failure, {})), ["retry", "log"]);
  });

  test("names a parquet as a parquet file", () => {
    const failure = new EngineError(UNREADABLE_FILE, "broken.parquet could not be read: x", {
      path: "/d/broken.parquet",
      reason: "parquet: File out of specification: The file must end with PAR1",
    });
    assert.equal(
      explain(failure, {}).headline,
      "broken.parquet is damaged, or is not really a parquet file",
    );
  });

  test("a csv that could not be read is not called damaged", () => {
    const failure = new EngineError(UNREADABLE_FILE, "a.csv could not be read: x", {
      path: "/d/a.csv",
      reason: "x",
    });
    assert.equal(explain(failure, {}).headline, "a.csv could not be read as a CSV file");
  });
});

describe("an encrypted workbook", () => {
  const encrypted = (encryption: string) =>
    new EngineError(UNREADABLE_FILE, "locked.xlsx could not be read: it is encrypted.", {
      path: "/d/locked.xlsx",
      reason: "it is encrypted.",
      encryption,
      fingerprint: FINGERPRINT,
    });

  test("with a password says so, and how to clear it", () => {
    const explained = explain(encrypted("password"), {});
    assert.equal(explained.headline, "locked.xlsx is protected with a password");
    assert.match(explained.advice, /Encrypt with Password/);
  });

  test("under a sensitivity label says so, and that only Office opens it", () => {
    const explained = explain(encrypted("rights_management"), {});
    assert.equal(explained.headline, "locked.xlsx is protected by a sensitivity label");
    assert.match(explained.advice, /Only Microsoft Office/);
  });

  test("some other way says it is encrypted", () => {
    assert.equal(explain(encrypted("unknown"), {}).headline, "locked.xlsx is encrypted");
  });

  test("is not offered as a report: Captain Grid read it correctly", () => {
    assert.deepEqual(actions(explain(encrypted("password"), {})), ["retry", "log"]);
  });
});

describe("a setting the reader refused", () => {
  const refused = () => {
    const reason = "a delimiter is one ASCII character, and '::' is not one";
    return new EngineError(UNREADABLE_FILE, `people.csv could not be read: ${reason}`, {
      path: "/home/me/people.csv",
      reason,
      refused: "delimiter",
    });
  };

  test("says the setting is at fault, in the reader's words, and not the file", () => {
    const explained = explain(refused(), {});
    assert.equal(explained.headline, "people.csv cannot be read with that delimiter");
    assert.match(explained.advice, /^A delimiter is one ASCII character/);
    assert.match(explained.advice, /Read as/);
    assert.doesNotMatch(explained.headline + explained.advice, /damaged|fresh copy/);
  });

  test("has nothing to report, and nothing to retry", () => {
    assert.deepEqual(actions(explain(refused(), {})), ["log"]);
  });

  test("names a header row past the file's end in words", () => {
    const reason = "its header row is set past its last row";
    const failure = new EngineError(UNREADABLE_FILE, `people.csv could not be read: ${reason}`, {
      path: "/home/me/people.csv",
      reason,
      refused: "header_row",
    });
    const explained = explain(failure, {});
    assert.equal(explained.headline, "people.csv cannot be read with that header row");
    assert.match(explained.advice, /^Its header row is set past its last row.*Read as\.$/);
  });

  test("remembered from last time, offers a Retry that reads from the first row", () => {
    const reason = "its header row is set past its last row";
    const failure = new EngineError(UNREADABLE_FILE, `people.csv could not be read: ${reason}`, {
      path: "/home/me/people.csv",
      reason,
      refused: "header_row",
    });
    const explained = explain(failure, { fromFirstRow: true });
    assert.equal(explained.headline, "people.csv cannot be read from the header row set for it");
    assert.match(
      explained.advice,
      /^Its header row is set past its last row.*Retry reads it from the first row\.$/,
    );
    assert.deepEqual(actions(explained), ["retry", "log"]);
  });
});

describe("a file that is not there", () => {
  const missing = new EngineError(
    UNREADABLE_FILE,
    "gone.csv could not be read: there is no file at /d/gone.csv",
    { path: "/d/gone.csv", reason: "there is no file at /d/gone.csv", missing: true },
  );

  test("says it is not there, and where it may have gone", () => {
    const explained = explain(missing, {});
    assert.equal(explained.headline, "gone.csv is not there");
    assert.match(explained.advice, /moved, renamed or deleted/);
  });

  test("has nothing to report", () => {
    assert.deepEqual(actions(explain(missing, {})), ["retry", "log"]);
  });
});

describe("a format Captain Grid does not read", () => {
  const unsupported = new EngineError(
    UNSUPPORTED_FORMAT,
    "notes.txt is not a format Captain Grid reads.",
    {
      path: "/d/notes.txt",
      extension: ".txt",
      supported: [".csv", ".parquet", ".xlsx"],
    },
  );

  test("names the format, and the ones it does read", () => {
    const explained = explain(unsupported, {});
    assert.equal(explained.headline, "Captain Grid does not read .txt files");
    assert.equal(explained.advice, "It reads .csv, .parquet and .xlsx files.");
  });

  test("offers no Retry, which would only fail again", () => {
    assert.deepEqual(actions(explain(unsupported, {})), ["log"]);
  });
});

describe("a failure that is not the file's", () => {
  test("Captain Grid's own says so, and blames Captain Grid", () => {
    const failure = new EngineError(
      INTERNAL,
      "Captain Grid could not prepare a workspace: disk full",
      {
        path: "/d/a.csv",
      },
    );
    const explained = explain(failure, {});
    assert.equal(explained.headline, "Captain Grid could not open a.csv");
    assert.match(explained.advice, /file is not at fault/);
    assert.equal(explained.details, "Captain Grid could not prepare a workspace: disk full");
    assert.deepEqual(actions(explained), ["retry", "log"]);
  });

  test("one with no file named still has a headline", () => {
    const explained = explain(new EngineError(INTERNAL, "boom"), {});
    assert.equal(explained.headline, "Captain Grid could not open this");
  });

  test("an environment that could not be built offers to build it", () => {
    const failure = new EngineError(ENVIRONMENT, "uv could not be downloaded.");
    const explained = explain(failure, {});
    assert.equal(explained.headline, "Captain Grid's Python environment is not ready");
    assert.deepEqual(explained.remedies, [
      { action: "rebuild", label: "Build Environment" },
      { action: "log", label: "Show Log" },
    ]);
  });

  test("one that is there and broken offers to rebuild it", () => {
    const failure = new EngineError(ENVIRONMENT, "It does not run.", { interpreter: "/py" });
    assert.equal(explain(failure, {}).remedies[0]?.label, "Rebuild Environment");
  });

  test("a sheet that is not there says so", () => {
    const failure = new EngineError(SHEET_NOT_FOUND, "a.xlsx has no sheet named Q3.", {
      path: "/d/a.xlsx",
    });
    const explained = explain(failure, {});
    assert.equal(explained.headline, "a.xlsx has no sheet by that name");
    assert.deepEqual(actions(explained), ["log"]);
  });
});

describe("where the file is named from", () => {
  test("an unreadable file with nothing to name it by is still called unreadable", () => {
    const failure = new EngineError(UNREADABLE_FILE, "could not be read", {});
    assert.equal(explain(failure, {}).headline, "The file could not be read");
  });

  test("a viewer's tab title stands in for the path, as a snapshot's does", () => {
    const failure = damaged("/tmp/snapshot-1/0.parquet");
    assert.match(explain(failure, { name: "df" }).headline, /^df is damaged/);
  });

  test("a Windows path is named by its last part", () => {
    assert.match(explain(damaged("C:\\data\\broken.xlsx"), {}).headline, /^broken\.xlsx /);
  });
});

describe("a comparison with one bad side", () => {
  const paths = { left: "/d/good.xlsx", right: "/home/me/data/broken.xlsx" };

  test("says which side it is", () => {
    assert.equal(explain(damaged(), { paths }).side, "right");
  });

  test("names a side by the name it was given, as a snapshot's is", () => {
    const named = { ...paths, names: { left: "a", right: "df" } };
    assert.match(explain(damaged(), { paths: named }).headline, /^df is damaged/);
  });

  test("a failure of neither side names none", () => {
    assert.equal(explain(new EngineError(INTERNAL, "boom"), { paths }).side, undefined);
  });

  test("a viewer's has no side", () => {
    assert.equal(explain(damaged(), {}).side, undefined);
  });
});
