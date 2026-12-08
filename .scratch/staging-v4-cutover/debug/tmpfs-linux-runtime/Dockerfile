FROM node:22.23.2-bookworm-slim@sha256:83f487e0a63425e5b4d146fb5e5be574bcbe1b7b843d3ebafdd95eaf7767a7e5
# The repository's POSIX no-replace publication calls /usr/bin/python3.
# This is a local test runtime, not a deployable application image.
RUN apt-get update && apt-get install -y --no-install-recommends python3
