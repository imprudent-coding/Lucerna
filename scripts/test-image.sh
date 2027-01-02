#!/usr/bin/env bash
# Builds the image, starts it with compose.yaml and checks it. Needs only Docker and curl.
# With the name of an image already on this computer, checks that one with compose.image.yaml.
# It uses a project of its own, so it does not touch a Lucerna already running on this computer.
set -euo pipefail
cd "$(dirname "$0")/.."

project="lucerna-test-$$-$RANDOM"
# These win over an .env file. Port 0 picks a free one.
export LUCERNA_HOST=127.0.0.1 LUCERNA_PORT=0 LUCERNA_ALLOWED_ORIGINS=
export LUCERNA_SETUP_CODE=code-of-the-image-test LUCERNA_TRUSTED_PROXIES=
start=(up -d --build --wait)
if [ $# -gt 0 ]; then
  export LUCERNA_IMAGE=$1 COMPOSE_FILE=compose.image.yaml
  start=(up -d --no-build --pull never --wait)
fi

compose() { docker compose --project-name "$project" "$@"; }
in_container() { compose exec -T lucerna "$@"; }
ok() { echo "ok: $*"; }
fail() {
  echo "FAILED: $*" >&2
  exit 1
}

remove_all() {
  docker rm --force --volumes "$project-files" >/dev/null 2>&1 || true
  compose down --volumes --remove-orphans --rmi local --timeout 5 >/dev/null 2>&1
}
cleanup() {
  local status=$?
  trap - EXIT
  trap '' INT TERM
  if [ "$status" -ne 0 ]; then compose logs --tail 50 >&2 || true; fi
  # In a process group of its own, which a second Ctrl-C does not reach.
  set -m
  remove_all &
  wait "$!" || echo "Could not clean up the project $project" >&2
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

default_config() {
  env -u LUCERNA_HOST -u LUCERNA_PORT \
    docker compose --project-name "$project" --env-file /dev/null --file "$1" config
}
defaults=$(default_config compose.yaml)
expect "address published by default" "127.0.0.1 3000" \
  "$(awk '$1 == "host_ip:" || $1 == "published:" { gsub(/"/, "", $2); print $2 }' <<<"$defaults" | paste -sd ' ' -)"
without_image() { sed -E '/^    image:/d; /^    build:$/,/^      dockerfile:/d'; }
[ "$(without_image <<<"$defaults")" = "$(default_config compose.image.yaml | without_image)" ] ||
  fail "compose.yaml and compose.image.yaml differ in more than the image"
ok "compose.image.yaml is the same as compose.yaml, apart from the image"

compose "${start[@]}"
container=$(compose ps -q lucerna)
image=$(docker inspect --format '{{.Image}}' "$container")
expect "health" healthy "$(docker inspect --format '{{.State.Health.Status}}' "$container")"

# Also because `down` would leave an anonymous volume behind.
expect "volume of /data" "${project}_data" \
  "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "$container")"

address=$(compose port lucerna 3000)
[[ $address == 127.0.0.1:* ]] || fail "published on $address, not only on this computer"
expect "GET /" 200 \
  "$(curl --noproxy 127.0.0.1 -s -o /dev/null -w '%{http_code}' "http://$address/")"

expect "user and group of the process" "1000 1000" \
  "$(in_container node -p 'const s = fs.readFileSync("/proc/1/status", "utf8"); `${/^Uid:\s+(\d+)/m.exec(s)[1]} ${/^Gid:\s+(\d+)/m.exec(s)[1]}`')"
expect "capabilities and privileges" "CapEff 0000000000000000 CapBnd 0000000000000000 NoNewPrivs 1" \
  "$(in_container awk -F ':[ \t]+' '/^(CapEff|CapBnd|NoNewPrivs):/ { print $1, $2 }' /proc/1/status | paste -sd ' ' -)"
expect "writing outside the volume" EROFS \
  "$(in_container node -p 'try { fs.writeFileSync("/app/probe", ""); "written" } catch (e) { e.code }')"
in_container sh -c 'echo probe > /data/probe && rm /data/probe' || fail "/data is not writable"
ok "/data is writable"

# From the only place that has it, because the image has no sources.
protocol=$(sed -n 's/^export const PROTOCOL_VERSION = \([0-9]*\);$/\1/p' packages/schema/src/handshake.ts)
[ -n "$protocol" ] || fail "the version of the protocol was not found"
expect "answer to the hello, after creating the administrator" welcome "$(in_container node -e '
  const headers = { Origin: "http://127.0.0.1:3000" };
  setTimeout(() => { console.log("no answer"); process.exit(); }, 10000);
  const body = JSON.stringify({
    code: process.env.LUCERNA_SETUP_CODE, name: "Test", password: "only for this test",
  });
  fetch("http://127.0.0.1:3000/api/setup", { method: "POST", headers, body }).then((answer) => {
    const Cookie = answer.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
    const socket = new WebSocket("ws://127.0.0.1:3000/ws", { headers: { ...headers, Cookie } });
    socket.onerror = () => { console.log("connection refused"); process.exit(); };
    socket.onopen = () => socket.send(JSON.stringify({ type: "hello", protocolVersion: Number(process.argv[1]) }));
    socket.onmessage = ({ data }) => { console.log(JSON.parse(data).type); process.exit(); };
  });
' "$protocol")"

# Beside the server, with the password from the standard input. The rest of the test signs in with it.
echo "another for this test" | in_container node apps/server/dist/main.js reset-password Test ||
  fail "the password of the administrator was not replaced"
ok "the administrator has a new password"

# A map goes through the image library and comes back from the volume.
expect "format and size of an uploaded map" "201 200 image/jpeg 33x20 ffd8ff" "$(in_container node -e '
  const zlib = require("node:zlib");
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.from([0, 0, 0, 33, 0, 0, 0, 20, 8, 0, 0, 0, 0]);
  const map = Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(Buffer.alloc(34 * 20))), chunk("IEND", Buffer.alloc(0)),
  ]);
  const address = "http://127.0.0.1:3000/api";
  const headers = { Origin: "http://127.0.0.1:3000" };
  const send = (path, body) => fetch(address + path, { method: "POST", headers, body });
  (async () => {
    const login = await send("/login", JSON.stringify({ name: "Test", password: "another for this test" }));
    headers.Cookie = login.headers.getSetCookie().map((line) => line.split(";")[0]).join("; ");
    const { campaign } = await (await send("/campaigns", JSON.stringify({ name: "Test" }))).json();
    const images = `/campaigns/${campaign.id}/images`;
    const upload = await send(`${images}?kind=map&name=map.png`, map);
    const { image } = await upload.json();
    const served = await fetch(`${address}${images}/${image.id}`, { headers });
    const start = Buffer.from(await served.arrayBuffer()).subarray(0, 3).toString("hex");
    console.log(upload.status, served.status, served.headers.get("content-type"),
      `${image.width}x${image.height}`, start);
  })().catch((error) => console.log(String(error)));
')"

# As root, because `find` fails if it cannot read a folder: an empty answer is never a mistake.
find_in_image() {
  docker run --rm --name "$project-files" --network none --user 0 --entrypoint find "$image" "$@"
}
unwanted=$(find_in_image / -xdev \( -path /proc -o -path /sys \) -prune -o \
  \( -name '.env*' -o -name .git -o -name '*.ts' -o -name '*.tsx' -o -name '*.map' \
  -o -name 'pnpm*' -o -name .pnpm -o -name npm \) -print)
[ -z "$unwanted" ] || fail "files that should not be in the image: $unwanted"
# Everything else in /app must be expected, at any depth. Folders count only if they are empty.
unwanted=$(find_in_image /app -name node_modules -prune -o \( ! -type d -o -empty \) \
  ! -path /app/LICENSE ! -path '/app/licenses/*.md' \
  ! -path /app/apps/server/package.json ! -path /app/apps/server/dist/main.js \
  ! -path /app/apps/web/dist/index.html \
  ! \( -path '/app/apps/web/dist/assets/*' ! -path '/app/apps/web/dist/assets/*/*' \) -print)
[ -z "$unwanted" ] || fail "unexpected files in /app: $unwanted"
in_container grep -q '^## ws ' /app/licenses/server.md || fail "no notice for ws"
in_container grep -q '^## react ' /app/licenses/web.md || fail "no notice for react"
# The terms of libvips and of the libraries inside it, listed in its README.md.
in_container sh -c 'grep -q LGPLv3 /app/apps/server/node_modules/@img/sharp-libvips-*/README.md &&
  test -s /usr/share/common-licenses/LGPL-3' || fail "no license for libvips"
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
