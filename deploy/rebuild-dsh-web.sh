#!/usr/bin/env bash
# rebuild-dsh-web.sh — rebuild and restart the office harness in one step.
#
# The unit runs built output from each package's lib/, so a rebuild and a
# restart are one operation: building underneath a running process races the
# files it is still serving. Run this detached if you are talking to the
# harness through the very GUI it is about to restart:
#
#     setsid nohup /root/deepseek-harness/deploy/rebuild-dsh-web.sh \
#       >/root/.dsh/rebuild.log 2>&1 < /dev/null &
#
# The one thing this script will not do is start a build that failed. A failed
# build leaves the service stopped and the log naming the step, which is
# recoverable; starting it would serve a half-written tree, which is not.

set -euo pipefail

REPO="${DSH_REPO:-/root/deepseek-harness}"
UNIT="${DSH_UNIT:-dsh-web}"
HEALTH_URL="${DSH_HEALTH_URL:-http://127.0.0.1:3080/}"

step() { printf '\n=== %s ===\n' "$1"; }

cd "$REPO"

step "pre-flight"
git rev-parse --abbrev-ref HEAD
git rev-parse --short HEAD
git status --porcelain | head -20
echo "node $(node --version) / pnpm $(pnpm --version)"

step "client stamp"
# Settings -> General shows the release version only when the client bundles
# carry DSH_CLIENT_VERSION. scripts/build.ts derives it from the checkout, but
# this script builds through build:lib/build:web directly, so stamp it here;
# without it the row hides itself and the GUI looks versionless.
export DSH_CLIENT_VERSION="$(node -p "require('./package.json').version")"
export DSH_CLIENT_COMMIT_HASH="$(git rev-parse HEAD)"
echo "stamp: $DSH_CLIENT_VERSION @ $DSH_CLIENT_COMMIT_HASH"

step "stopping $UNIT"
# Stopping first is the point of this script: it is what makes the rebuild safe.
systemctl stop "$UNIT"
echo "stopped"

step "clean"
# Stale lib/ output is the failure this guards against. A package that moved
# left its old build behind, tsdown resolved the package name to that leftover
# through a hoisted node_modules link, and the build died on a symbol the
# current source no longer exports. Cleaning costs a few minutes and removes
# the whole class of problem; skipping it risks a failed build that strands the
# service, which costs a lot more.
pnpm run clean

step "pnpm install"
# Restores what clean took. It does NOT prune a stale hoisted link in
# node_modules/.pnpm/node_modules for a package that has moved -- that link
# survives and still resolves to the abandoned directory. If a build ever fails
# on a symbol that appears nowhere in src/, look for one first:
#   find . -maxdepth 6 -type l -lname '*<package-dir>*'
pnpm install

step "build:lib"
# tsc is the long pole and the one thing worth a large heap. The harness's own
# script already passes 4096; this box has 8 GB, so leave it alone.
pnpm run build:lib

step "build:web"
pnpm run build:web

step "starting $UNIT"
systemctl start "$UNIT"

step "health check"
for attempt in $(seq 1 30); do
  if code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$HEALTH_URL"); then
    if [ "$code" = "200" ]; then
      echo "$HEALTH_URL -> 200 after ${attempt}s"
      break
    fi
  fi
  if [ "$attempt" = "30" ]; then
    echo "FAILED: $HEALTH_URL did not answer 200 within 30s" >&2
    systemctl status "$UNIT" --no-pager >&2 || true
    journalctl -u "$UNIT" -n 40 --no-pager >&2 || true
    exit 1
  fi
  sleep 1
done

step "profile loaded the scoping plugin?"
if grep -q "session-scope" /root/.dsh/web.log 2>/dev/null; then
  echo "  session-scope mentioned in web.log"
else
  echo "  no session-scope line in web.log (it logs nothing on a clean load)"
fi

step "profile plugins accept this dsh release"
# A profile plugin declares `engines.dsh`; when this checkout falls outside that
# range the loader SKIPS the bundle with a warning and the service still answers
# 200 -- the GUI just has no models. The health check above therefore cannot see
# it. The 0.3.0-rc.2 move hit exactly this: dshmarket 1.66.5 and the 0.19.x
# commandcode provider both refused the release while the page loaded fine.
if grep -qi "incompatible with dsh" /root/.dsh/web.log 2>/dev/null; then
  echo "FAILED: a profile plugin refuses this dsh release:" >&2
  grep -i "incompatible with dsh" /root/.dsh/web.log | head -10 >&2
  printf '\nBump the pins in %s and re-run this script.\n' "${DSH_HOME:-/root/.dsh}/profiles/web/package.json" >&2
  printf 'Compatible pins for 0.3.0-rc.2: dsh-opencode-go 0.6.3, dshmarket 1.88.2.\n' >&2
  exit 1
else
  echo "  no incompatible-bundle warnings"
fi

step "done"
systemctl status "$UNIT" --no-pager | head -12
