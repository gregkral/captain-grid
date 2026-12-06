"""Failures the engine can name.

ADR-0018 fixes a closed set of domain error codes — ``environment``,
``unreadable_file``, ``unsupported_format``, ``sheet_not_found``, ``cancelled``,
``internal`` — each carrying a human message and machine-readable data, because a
front end cannot branch on a sentence. The whole set is named here because the
protocol has to map all of it; ``environment`` belongs to the host rather than to
any code in this package, and says so. ``interpreter`` and ``missing_package``
named failures of the user's own Python, which Captain Grid no longer runs in
(ADR-0034), and were retired with it. ``cancelled`` is the one the two
ends share: the host raises it today for a comparison stopped while it opened
(ADR-0028), and this package raises it for the re-compare case ADR-0018 describes.
"""

ENVIRONMENT = "environment"
"""Captain Grid's own Python environment is not there and could not be built, or does not run.

The host's: it builds the environment this package runs in (ADR-0034), and a
failure to build it is over before this package is imported.
"""

UNREADABLE_FILE = "unreadable_file"
"""A file Captain Grid should be able to read, that it could not."""

UNSUPPORTED_FORMAT = "unsupported_format"
"""A file Captain Grid does not read at all."""

SHEET_NOT_FOUND = "sheet_not_found"
"""A workbook without the sheet asked for by name. A remembered pick that has gone is not
this: the first sheet is read instead and ``Described.missing_sheet`` says so."""

CANCELLED = "cancelled"
"""The user stopped waiting for the request, so it has no answer to give.

Where a comparison was already on screen, the previous good alignment is still
live and it is this code that says the view need not blank (ADR-0018). Where one
was still opening there was never an alignment to keep, and cancelling is the
host killing the process outright (ADR-0028) — the same code, because what a
front end does with it is the same either way, and the half-built work is
discarded in both.
"""

INTERNAL = "internal"
"""Captain Grid itself could not do its job, on a file that is not at fault.

The temp directory it converts through is the reader's case: a full disk is not
an unreadable spreadsheet, and saying so would send the user to look at the
wrong thing.
"""


CODES = (
    ENVIRONMENT,
    UNREADABLE_FILE,
    UNSUPPORTED_FORMAT,
    SHEET_NOT_FOUND,
    CANCELLED,
    INTERNAL,
)
"""The closed set, in the order ADR-0018 states it.

Closed is the point: a front end branches on these and on nothing else, so a
failure that is none of them is ``INTERNAL`` rather than a new code invented at
the call site.
"""


class EngineError(Exception):
    """A failure with a name a caller can branch on, not just a sentence to show.

    Everything the engine raises past its own boundary is one of these: the
    protocol layer turns ``code``, ``message`` and ``data`` straight into a
    JSON-RPC error object, and nothing above has to recognise a polars exception.
    """

    def __init__(self, code: str, message: str, **data: object) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.data = data
