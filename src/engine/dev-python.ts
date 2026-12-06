/** The interpreter that `uv sync` puts in this repo, which the tests run on, and CI has too. */
import { resolve } from "node:path";

export const DEV_PYTHON = resolve(".venv/bin/python");
