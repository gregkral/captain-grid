/**
 * The engine's closed set of failures, on the extension host's side of the pipe.
 *
 * This mirrors `engine/captain_grid_engine/errors.py`, and mirrors it deliberately:
 * ADR-0018 fixes the set so that a front end branches on a code rather than on a
 * sentence, and a front end that cannot name the codes cannot branch on them.
 * The two files are one contract with two implementations, which is what the
 * `initialize` handshake exists to keep in step.
 *
 * `environment` is raised here and never by the engine — an engine that could
 * report an environment that could not be built, or does not run, is an engine
 * that already started. `interpreter` and `missing_package` named failures of
 * the user's own Python, which Captain Grid no longer runs in (ADR-0034), and were
 * retired with it.
 * `cancelled` is the one the two ends share: this side raises it for a
 * comparison stopped while it opened, because the stop is a kill and leaves
 * nothing able to answer (ADR-0028), and the engine raises it for the re-compare
 * case ADR-0018 describes — an apply the user cancelled (ADR-0013).
 */

/**
 * Captain Grid's own Python environment is not there and could not be built, or is
 * there and does not run, or has lost a package it was built with. Raised here.
 *
 * ADR-0034 moved the engine onto the [[managed environment]], and a failure of
 * an environment Captain Grid builds is not one the user fixes by choosing another
 * Python — so it is not `interpreter`, and the action behind it is a rebuild.
 */
export const ENVIRONMENT = "environment";

/** A file Captain Grid should be able to read, that it could not. */
export const UNREADABLE_FILE = "unreadable_file";

/** A file Captain Grid does not read at all. */
export const UNSUPPORTED_FORMAT = "unsupported_format";

/** A workbook without the sheet asked for by name (the CLI; a remembered pick falls back instead). */
export const SHEET_NOT_FOUND = "sheet_not_found";

/**
 * The user stopped waiting for the request, so it has no answer to give.
 *
 * Two mechanisms answer to this one code, told apart by whether the comparison
 * had ever answered. One that was already on screen unwinds at a phase boundary
 * and leaves its previous good alignment live (ADR-0018); one that was still
 * opening is stopped by killing its process, because there is no alignment to
 * keep and nothing else works mid-`collect` (ADR-0028). The host raises it for
 * the second, which is why a code the engine has never sent is not dead.
 */
export const CANCELLED = "cancelled";

/** Captain Grid itself could not do its job, on files that are not at fault. */
export const INTERNAL = "internal";

/**
 * The closed set, in the order ADR-0018 states it.
 *
 * Closed is the point: a code that is none of these is `internal` rather than a
 * new one invented at the call site.
 */
export const CODES = [
  ENVIRONMENT,
  UNREADABLE_FILE,
  UNSUPPORTED_FORMAT,
  SHEET_NOT_FOUND,
  CANCELLED,
  INTERNAL,
] as const;

export type EngineErrorCode = (typeof CODES)[number];

/**
 * The window's folder is not trusted, so no engine started (ADR-0104). The host
 * makes this code, and it is outside the closed set: no engine took part, and
 * none can send it, so `asCode` does not know it. It is the one code that an
 * `EngineError` carries from outside the closed set; `key_not_found` and
 * `not_in_git` are codes of a reply (`reply.ts`), and are no `EngineError`.
 */
export const UNTRUSTED_FOLDER = "untrusted_folder";

/** What an `EngineError` can say: the closed set, and the one code of the host. */
export type EngineFailureCode = EngineErrorCode | typeof UNTRUSTED_FOLDER;

/** Whatever came back on the wire, reduced to a code this side can branch on. */
export function asCode(given: unknown): EngineErrorCode {
  return (CODES as readonly string[]).includes(given as string)
    ? (given as EngineErrorCode)
    : INTERNAL;
}

/**
 * A failure with a name, not just a sentence to show.
 *
 * `data` is whatever the engine sent alongside the code, and is the machine-
 * readable half ADR-0018 asks for: it is what lets an environment failure
 * offer a Rebuild where there is an environment to rebuild.
 */
export class EngineError extends Error {
  code: EngineFailureCode;
  data: Record<string, unknown>;

  constructor(code: EngineFailureCode, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.name = "EngineError";
    this.code = code;
    this.data = data;
  }
}

/** Whatever went wrong, as the one line a banner has room for. */
export function sentence(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}
