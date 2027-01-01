#!/usr/bin/env bash
# Builds the image, starts it with compose.yaml and checks it. Needs only Docker and curl.
# It uses a project of its own, so it does not touch a Lucerna already running on this computer.
set -euo pipefail
cd "$(dirname "$0")/.."

project="lucerna-test-$$-$RANDOM"
# These win over an .env file. Port 0 picks a free one.
export LUCERNA_HOST=127.0.0.1 LUCERNA_PORT=0 LUCERNA_ALLOWED_ORIGINS=

compose() { docker compose --project-name "$project" "$@"; }
in_container() { compose exec -T lucerna "$@"; }
ok() { echo "ok: $*"; }
fail() {
  echo "FAILED: $*" >&2
  exit 1
}

cleanup() {
  local status=$?
  trap - EXIT
  if [ "$status" -ne 0 ]; then compose logs --tail 50 >&2 || true; fi
  compose down --volumes --rmi local --timeout 5 >/dev/null 2>&1 ||
    echo "Could not clean up the project $project" >&2
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

expect() {
  [ "$2" = "$3" ] || fail "$1: expected '$2', got '$3'"
  ok "$1: $3"
}

installation_id() {
  in_container node -e '
    const sqlite = require("/app/apps/server/node_modules/better-sqlite3");
    const database = sqlite("/data/lucerna.db", { readonly: true });
    console.log(database.prepare("SELECT id FROM installation").get().id);
  '
}

compose up -d --build --wait
container=$(compose ps -q lucerna)
image=$(docker inspect --format '{{.Image}}' "$container")
expect "health" healthy "$(docker inspect --format '{{.State.Health.Status}}' "$container")"

address=$(compose port lucerna 3000)
[[ $address == 127.0.0.1:* ]] || fail "published on $address, not only on this computer"
for path in / /demo; do
  expect "GET $path" 200 \
    "$(curl --noproxy 127.0.0.1 -s -o /dev/null -w '%{http_code}' "http://$address$path")"
done

expect "user and group of the process" "1000 1000" \
  "$(in_container node -p 'const s = fs.readFileSync("/proc/1/status", "utf8"); `${/^Uid:\s+(\d+)/m.exec(s)[1]} ${/^Gid:\s+(\d+)/m.exec(s)[1]}`')"
expect "writing outside the volume" EROFS \
  "$(in_container node -p 'try { fs.writeFileSync("/app/probe", ""); "written" } catch (e) { e.code }')"
in_container sh -c 'echo probe > /data/probe && rm /data/probe' || fail "/data is not writable"
ok "/data is writable"

expect "answer to the hello" welcome "$(in_container node -e '
  const socket = new WebSocket("ws://127.0.0.1:3000/ws", {
    headers: { Origin: "http://127.0.0.1:3000" },
  });
  setTimeout(() => { console.log("no answer"); process.exit(); }, 5000);
  socket.onerror = () => { console.log("connection refused"); process.exit(); };
  socket.onopen = () => socket.send(JSON.stringify({ type: "hello", protocolVersion: 1 }));
  socket.onmessage = ({ data }) => { console.log(JSON.parse(data).type); process.exit(); };
')"

# `find` also fails if it cannot read a folder, so an empty answer is never a mistake.
unwanted=$(docker run --rm --network none --user 0 --entrypoint find "$image" / -xdev \
  \( -path /proc -o -path /sys \) -prune -o \
  \( -name '.env*' -o -name .git -o -name '*.ts' -o -name '*.tsx' -o -name '*.map' \
  -o -name .pnpm -o -name 'pnpm*' -o -name npm -o -path '/app/*/src' -o -path '/app/*/test' \) -print)
[ -z "$unwanted" ] || fail "files that should not be in the image: $unwanted"
expect "files in /app" "LICENSE apps licenses" "$(in_container ls /app | paste -sd ' ' -)"
in_container grep -q '^## ws ' /app/licenses/server.md || fail "no notice for ws"
in_container grep -q '^## react ' /app/licenses/web.md || fail "no notice for react"
ok "only what runs, with the licenses"

id=$(installation_id)
[ -n "$id" ] || fail "no installation id"
compose restart
compose up -d --wait
expect "installation after a restart" "$id" "$(installation_id)"
compose down
compose up -d --wait
expect "installation after down and up" "$id" "$(installation_id)"

container=$(compose ps -q lucerna)
SECONDS=0
docker stop "$container" >/dev/null
seconds=$SECONDS
expect "exit code after docker stop" 0 "$(docker inspect --format '{{.State.ExitCode}}' "$container")"
[ "$seconds" -le 5 ] || fail "docker stop took $seconds seconds"
ok "docker stop took $seconds seconds"

bytes=$(docker image inspect --format '{{.Size}}' "$image")
echo "Image size: $((bytes / 1000000)) MB"
