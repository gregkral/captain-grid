# The UI suite's container (ADR-0050, ADR-0079):
# Linux VS Code on a virtual display (Xvfb), so that no window, focus, pointer
# or clipboard reaches the developer's screen. Built for the machine's own
# architecture, linux/arm64 on Apple Silicon, so nothing is emulated.
#
# The build context is only what this file copies (scripts/e2e-container.sh
# sends it as a tar): the repo's package files, for the suite's node_modules.
FROM node:26-slim

# The latest stable VS Code, from its .deb, which pulls in the libraries that
# VS Code and Chromium need. Xvfb is the screen, git and rsync are for the
# suite and run.sh, and the fonts are for the grid's text. python3 is the
# Python that a Mac has on its PATH: the Python Debugger runs its adapter on
# it, and without one a debug session stops as it starts.
#
# CODE_STAMP is the time of the VS Code download (scripts/e2e-container.sh).
# A new stamp misses the build cache here, so the step gets the latest VS
# Code; the same stamp keeps the cached step.
ARG CODE_STAMP
RUN echo "VS Code of $CODE_STAMP" && apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && curl -fsSL -o /tmp/code.deb \
      "https://update.code.visualstudio.com/latest/linux-deb-$(dpkg --print-architecture)/stable" \
 && apt-get install -y --no-install-recommends \
      /tmp/code.deb xvfb xauth git rsync python3 python-is-python3 \
      fonts-dejavu-core fonts-liberation \
      libasound2 libgbm1 libsecret-1-0 libxkbfile1 libnss3 libgtk-3-0 \
 && rm -rf /tmp/code.deb /var/lib/apt/lists/*

# The same uv as on the developer's machine.
COPY --from=ghcr.io/astral-sh/uv:0.12.17 /uv /uvx /usr/local/bin/

# The repo's Playwright and the rest of its node_modules, for Linux. run.sh
# links them into the copy of the repo.
WORKDIR /opt/cg
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && chown -R node:node /opt/cg \
 && mkdir /work && chown node:node /work

USER node
# Playwright's ffmpeg, for each test's video.
RUN npx playwright install ffmpeg

# The suite's working folders live on a Docker volume at /work. The uv
# variables are for the uv that the tests run themselves (e2e/files.ts);
# VS Code gets its profile's own uv cache. run.sh is read from the shared
# repo, so a change to it needs no new image.
ENV DISPLAY=:100 \
    UV_CACHE_DIR=/work/uv-cache \
    UV_PYTHON_INSTALL_DIR=/work/uv-python \
    UV_PROJECT_ENVIRONMENT=/work/venv
ENTRYPOINT ["/src/e2e/container/run.sh"]
