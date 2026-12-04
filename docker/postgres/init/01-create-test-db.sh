#!/bin/sh
# Runs once, the first time the Postgres container starts with an empty volume.
# Creates a second database for automated tests, so tests never touch your real data.
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -c "CREATE DATABASE ${POSTGRES_DB}_test OWNER \"$POSTGRES_USER\";"
