# The rival benchmark's image (ADR-0119): the UI suite's image (Dockerfile here),
# with Data Wrangler and its Python, for the Docker run of the Open and scroll
# table (make rival-bench without HOST=1).
#
# The build context is only scripts/datawrangler/ (scripts/e2e-container.sh
# sends it as a tar). A change to a file there, or a new UI suite image, builds
# this image again, so a rerun never quietly measures another version.
FROM captain-grid-e2e

USER root
RUN mkdir /opt/rival && chown node:node /opt/rival
USER node
COPY --chown=node:node scripts/datawrangler/ /opt/rival/datawrangler/

# The pinned extensions of extensions.txt, each id@version, and what they
# depend on: VS Code's CLI installs them into a scratch profile, and keeps the
# .vsix files that it downloaded. The spec installs these files into each
# job's profile, with no network (e2e/rival-bench.spec.ts).
RUN pins=$(grep -v -e '^[[:space:]]*#' -e '^[[:space:]]*$' /opt/rival/datawrangler/extensions.txt) \
 && set -- && for pin in $pins; do set -- "$@" --install-extension "$pin"; done \
 && code --user-data-dir /tmp/pins/data --extensions-dir /tmp/pins/extensions "$@" \
 && mkdir /opt/rival/vsix \
 && for file in /tmp/pins/data/CachedExtensionVSIXs/*; do \
      mv "$file" "/opt/rival/vsix/$(basename "$file").vsix"; \
    done \
 && rm -rf /tmp/pins

# Data Wrangler's Python: the venv of the uv project, from its lock as it is,
# on a Python that uv installs into the image.
RUN UV_PROJECT_ENVIRONMENT=/opt/rival/venv UV_PYTHON_INSTALL_DIR=/opt/rival/python \
    UV_CACHE_DIR=/tmp/uv-cache uv sync --locked --project /opt/rival/datawrangler \
 && rm -rf /tmp/uv-cache

# RIVAL_IMAGE tells the runner that it is in this image (scripts/rival_vscode.py).
# The rival benchmark's VS Code profile is on the Docker volume, so that its managed
# environment is kept between runs.
ENV RIVAL_IMAGE=/opt/rival \
    RIVAL_PROFILE=/work/rival-profile
