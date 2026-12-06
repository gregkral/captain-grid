"""Puts `scripts/` on the import path, so that the tests import the supervisor as `features`."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
