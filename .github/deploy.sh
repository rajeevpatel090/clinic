#!/usr/bin/env bash
# Sends the current commit to Embarko, waits until it is live, then checks the site.
set -euo pipefail

app=sehatsaathi
api=${EMBARKO_API:-https://ship.embarko.ai}
site=${SITE_URL:-https://$app.embarko.app}
wait=${POLL_SECONDS:-10}
token=$(printf %s "${EMBARKO_TOKEN:-}" | tr -d '[:space:]')

fail() {
  echo "::error::$1"
  exit 1
}
field() { node -p "try { JSON.parse(require('fs').readFileSync('reply.json', 'utf8'))['$1'] ?? '' } catch { '' }"; }

[ -n "$token" ] || fail "Add the EMBARKO_TOKEN secret in the GitHub repository settings, then run this workflow again."

git archive --format=tar.gz -o app.tar.gz HEAD -- . ':!tests' ':!docs' ':!.github'
note=$(git log -1 --format=%s | LC_ALL=C tr -cd '[:print:]' | cut -c1-200)

code=$(curl -sS -m 180 -o reply.json -w '%{http_code}' -X POST "$api/apps" --oauth2-bearer "$token" \
  -H "X-App-Name: $app" -H 'X-Agent-Name: github-actions' -H "X-App-Version: $(git rev-parse HEAD)" \
  -H "X-Deploy-Note: ${note:-Update from GitHub}" -F 'source=@app.tar.gz')

case "$code" in
  200 | 202) echo "Embarko accepted the update." ;;
  401) fail "Embarko did not accept the key. Create a new one and update the EMBARKO_TOKEN secret." ;;
  429) fail "Embarko refused the update ($(field code)). The daily limit resets at 5:30 am India time. Run this workflow again after that." ;;
  *) fail "Embarko refused the update: $code $(field code). $(field next)" ;;
esac

status=
for _ in $(seq 90); do
  sleep "$wait"
  curl -sS -m 20 -o reply.json --oauth2-bearer "$token" "$api/apps/$app/status" || continue
  status=$(field status)
  echo "Status: $status"
  case "$status" in
    live) break ;;
    failed | crashed) fail "The new version did not start ($status). Open Logs in the Embarko dashboard to see why." ;;
  esac
done
[ "$status" = live ] || fail "The update is taking too long. Check the Embarko dashboard."

for _ in $(seq 12); do
  if curl -sS -m 20 "$site/healthz" | grep -q '"database":"postgres"'; then
    echo "::notice::The live site is updated: $site"
    exit 0
  fi
  sleep "$wait"
done
fail "Embarko says the app is live, but $site is not answering correctly."
