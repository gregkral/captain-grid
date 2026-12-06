"""Stdio entry point for the engine process.

Nothing but protocol JSON may ever be written to stdout; logs go to stderr,
which the extension surfaces in an output channel (ADR-0011). The protocol
itself is ``protocol.py``; this is the name the interpreter starts at.
"""

from .protocol import serve


def main() -> int:
    return serve()


if __name__ == "__main__":
    raise SystemExit(main())
