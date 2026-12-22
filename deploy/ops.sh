#!/bin/sh
# The longer jobs behind the Makefile: run them through make (make help).
#   sh deploy/ops.sh setup | check-env | status | backup | backups | restore <file> | users
# COMPOSE says which stack: production (docker compose) unless make's ENV=dev.
set -eu
COMPOSE=${COMPOSE:-docker compose}
DATA=/data/sdp.sqlite
NODE='node --disable-warning=ExperimentalWarning'

die() {
  echo "$*" >&2
  exit 1
}

# A setting from the environment, or else from .env.
env_value() {
  eval "value=\${$1:-}"
  if [ -z "$value" ] && [ -f .env ]; then
    value=$(sed -n "s/^$1=//p" .env | tail -n 1 | sed "s/^[\"']//; s/[\"']\$//")
  fi
  echo "$value"
}

api_running() {
  [ -n "$($COMPOSE ps -q --status running api 2>/dev/null)" ]
}

# Runs a command beside the data: in the running API, or else in a
# container of its own that's gone when it's done.
in_api() {
  if api_running; then
    $COMPOSE exec -T api "$@"
  else
    $COMPOSE run --rm --no-deps -T api "$@"
  fi
}

confirm() {
  [ "${YES:-}" = 1 ] && return 0
  printf '%s [y/N] ' "$1"
  read -r answer
  [ "$answer" = y ] || [ "$answer" = Y ] || die 'Nothing changed.'
}

setup() {
  if [ -f .env ]; then
    # Settings added since .env was made, with their defaults, on a line
    # of their own even if the file doesn't end with one.
    [ -z "$(tail -c 1 .env)" ] || echo >>.env
    grep -E '^[A-Z_]+=' .env.example | while IFS= read -r line; do
      key=${line%%=*}
      if ! grep -q "^$key=" .env; then
        echo "$line" >>.env
        echo "Added $key to .env."
      fi
    done
  else
    cp .env.example .env
    echo 'Made .env: fill in OWNER_EMAIL and TUNNEL_TOKEN, then run make deploy.'
  fi
  chmod 600 .env
  # Made here, they belong to you; made by Docker, they'd belong to root.
  mkdir -p public/private-content backups
}

check_env() {
  [ -f .env ] || die 'No .env yet: run make setup, then fill it in.'
  if [ -z "$(env_value OWNER_EMAIL)" ]; then
    echo 'Note: OWNER_EMAIL is empty in .env, so nobody gets the personal' >&2
    echo 'readings or the data kept before there were accounts.' >&2
  fi
  if [ -z "$(env_value CF_ACCESS_AUD)" ]; then
    echo 'Note: CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD are empty in .env, so the' >&2
    echo "API can't check Cloudflare's signed token: nobody gets the personal" >&2
    echo 'readings, and app accounts are not tied to Access sign-ins.' >&2
  fi
  case ",$(env_value COMPOSE_PROFILES)," in
  *,tunnel,*)
    [ -n "$(env_value TUNNEL_TOKEN)" ] ||
      die 'TUNNEL_TOKEN is empty in .env. Fill it in, or set COMPOSE_PROFILES= to use a tunnel you already run.'
    ;;
  esac
}

status() {
  $COMPOSE ps
  ids=$($COMPOSE ps -q)
  if [ -n "$ids" ]; then
    echo
    # shellcheck disable=SC2086 # one argument per container
    docker stats --no-stream \
      --format 'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}' $ids
  fi
  echo
  docker image ls --filter 'reference=system-design-*' \
    --filter 'reference=cloudflare/cloudflared' \
    --format 'table {{.Repository}}\t{{.Size}}\t{{.CreatedSince}}'
  echo
  if api_running; then
    echo "Data: $($COMPOSE exec -T api du -sh /data | cut -f1)"
  fi
  count=$(find backups -name 'sdp-*.sqlite.gz' 2>/dev/null | wc -l | tr -d ' ')
  echo "Backups: $count in backups/ ($(du -sh backups 2>/dev/null | cut -f1 || echo 0))"
}

backup() {
  # Backups hold every account's password hash: readable by you alone.
  umask 077
  mkdir -p backups
  name="backups/sdp-$(date +%Y-%m-%d-%H%M%S).sqlite.gz"
  # A consistent copy made beside the data, then sent here compressed. One
  # left by a backup that was cut short goes first.
  if ! in_api sh -c "set -e
    rm -f /data/.backup.sqlite
    trap 'rm -f /data/.backup.sqlite' EXIT
    $NODE server/data.ts backup /data/.backup.sqlite >&2
    gzip -c /data/.backup.sqlite" >"$name.part" ||
    ! gzip -t "$name.part" 2>/dev/null; then
    rm -f "$name.part"
    die 'Backup failed: nothing saved.'
  fi
  mv "$name.part" "$name"
  echo "Saved $name ($(du -h "$name" | cut -f1))."
  # A restore's safety backup keeps every older one: one may be the file
  # being restored.
  [ "${PRUNE:-yes}" = yes ] || return 0

  keep=$(env_value BACKUP_KEEP | tr -cd 0-9)
  # At least the one just made.
  [ "${keep:-14}" -ge 1 ] 2>/dev/null || keep=1
  newest_first | tail -n +"$((${keep:-14} + 1))" |
    while IFS= read -r old; do
      rm -f "$old"
      echo "Removed the older $old."
    done
}

newest_first() {
  for file in backups/sdp-*.sqlite.gz; do
    [ -f "$file" ] && echo "$file"
  done | sort -r
}

backups() {
  if [ -n "$(newest_first)" ]; then
    newest_first | while IFS= read -r file; do
      echo "$(du -h "$file" | cut -f1)	$file"
    done
  else
    echo 'No backups yet: make backup makes one.'
  fi
}

restore() {
  file=${1:-}
  [ -n "$file" ] || die 'Say which: make restore FILE=backups/<name>.sqlite.gz'
  [ -f "$file" ] || die "No such file: $file"
  case $file in
  *.gz)
    unpack='gunzip -c'
    # sh can't see a failure inside a pipe, so the file is tested first.
    gzip -t "$file" 2>/dev/null || die "Not restored: $file is damaged."
    ;;
  *) unpack='cat' ;;
  esac

  echo "Checking $file..."
  if ! $unpack "$file" | in_api sh -c "set -e
    cat >/data/.restore.sqlite
    $NODE server/data.ts check /data/.restore.sqlite"; then
    in_api rm -f /data/.restore.sqlite
    die "Not restored: $file can't be used."
  fi
  confirm "Replace everyone's data with $file? The current data is backed up first."

  if in_api test -f "$DATA"; then PRUNE=no backup; fi
  was_running=no
  if api_running; then was_running=yes; fi
  $COMPOSE stop api
  $COMPOSE run --rm --no-deps -T api sh -c "set -e
    mv /data/.restore.sqlite $DATA
    rm -f $DATA-journal $DATA-wal $DATA-shm"
  if [ "$was_running" = yes ]; then $COMPOSE up -d --wait api; fi
  echo "Restored $file."
}

users() {
  in_api sh -c "$NODE server/data.ts users"
}

case "${1:-}" in
setup) setup ;;
check-env) check_env ;;
status) status ;;
backup) backup ;;
backups) backups ;;
restore) restore "${2:-}" ;;
users) users ;;
*) die 'Usage: ops.sh setup | check-env | status | backup | backups | restore <file> | users' ;;
esac
