#!/usr/bin/env bash
# Run the headless-browser check.
#
# Playwright and its browser come from the environment when there is one to take:
# `nix develop` exports PLAYWRIGHT_ENTRY and PLAYWRIGHT_BROWSERS_PATH for the pair
# pinned in flake.nix. Where nothing is exported -- a laptop that ran `npm install`
# plus `npx playwright install chromium` -- they stay unset and Playwright resolves
# its own browser. `--no-sandbox` is passed regardless, because this container gives
# Chromium no user namespace.
#
# An empty variable is not the same as an absent one downstream: browser-check reads
# PLAYWRIGHT_ENTRY='' as a module id, so nothing is exported unless it was found, and
# an inherited value is never overwritten. Guessing on top of the flake's pinned
# Playwright would silently swap in whichever browser sorted last out of /nix/store.
set -euo pipefail

if ! command -v node >/dev/null 2>&1; then
  NODE_BIN="$(ls -1 /nix/store/*node*/bin/node 2>/dev/null | sort -V | tail -1)"
else
  NODE_BIN="$(command -v node)"
fi

mkdir -p .tmp/shots

if [ -z "${PLAYWRIGHT_ENTRY:-}" ]; then
  candidate="/tmp/codex"
  for dir in "$candidate"/*/source/node_modules "$candidate"/*/node_modules; do
    if [ -f "$dir/playwright/index.js" ]; then
      export PLAYWRIGHT_ENTRY="$dir/playwright/index.js"
      break
    fi
  done
fi

# Which engine, and where its binary lives.
#
# CI runs Chromium, which is what the committed goldens were painted with. Firefox is
# offered because a container can have Firefox and not be allowed to start Chromium, and
# being unable to *look at the page locally* is a worse trade than knowing the goldens
# belong to the other engine -- so browser-check.mjs names the engine in every golden
# failure. The binary is located inside the registry the flake pins, never by sorting
# /nix/store, so the executable and the registry cannot disagree.
ENGINE="${BROWSER:-chromium}"
export BROWSER="$ENGINE"

if [ -z "${BROWSER_PATH:-}" ]; then
  case "$ENGINE" in
    chromium) pattern="chromium-*/chrome-linux*/chrome" ;;
    firefox)  pattern="firefox-*/firefox/firefox" ;;
    *) pattern="" ;;
  esac
  found=""
  if [ -n "${PLAYWRIGHT_BROWSERS_PATH:-}" ] && [ -n "$pattern" ]; then
    found="$(ls -1 "$PLAYWRIGHT_BROWSERS_PATH"/$pattern 2>/dev/null | sort -V | tail -1 || true)"
  fi
  if [ -z "$found" ] && [ -n "$pattern" ]; then
    found="$(ls -1 /nix/store/*playwright-browsers*/$pattern 2>/dev/null | sort -V | tail -1 || true)"
  fi
  if [ -n "$found" ]; then
    export BROWSER_PATH="$found"
    # Adopt the registry this binary came from only when none was exported, so a pinned
    # registry is never silently replaced by a resident one.
    export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$(dirname "$(dirname "$(dirname "$found")")")}"
  elif [ -n "$pattern" ]; then
    echo "no $ENGINE binary found; set BROWSER_PATH or PLAYWRIGHT_BROWSERS_PATH" >&2
    exit 1
  fi
fi

echo "engine:     $ENGINE"
echo "playwright: ${PLAYWRIGHT_ENTRY:-resolved by Playwright from its own package}"
if [ -n "${CHROMIUM_PATH:-}" ]; then
  echo "browser:    $BROWSER_PATH"
else
  echo "browser:    ${PLAYWRIGHT_BROWSERS_PATH:-resolved by Playwright from its own download}"
fi

"$NODE_BIN" tools/browser-check.mjs "${1:-.tmp/shots}"
