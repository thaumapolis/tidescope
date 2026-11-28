#!/usr/bin/env bash
# Put the pinned toolchain on PATH from /nix/store, with no nix daemon and no network.
#
# flake.nix remains the definition of what is pinned. This exists because a machine can
# hold every one of those paths already materialised in its store while the daemon and
# the network are unreachable, and "nix is blocked" is not the same statement as "node
# is missing" -- without it, no check in this repo can run at all in that container.
#
# Three differences from `nix develop`, each a reason to prefer the flake when it works:
#   * esbuild resolves from whichever project's node_modules is resident. This repo's own
#     is preferred by name, but if only a sibling project's is present the patch level can
#     differ from package-lock.json, and the script says which one it used.
#   * `pkgs.playwright` may not be materialised at all, leaving playwright-core. Same
#     protocol version, not the same object the flake names.
#   * FONTCONFIG_FILE is not set, so text metrics follow whatever fontconfig has. This
#     container ships one font, which is exactly why committed goldens must be painted by
#     the flake's shell -- in CI, or locally where a real font set exists -- not by this.
#
# Node is taken as the newest resident full nodejs, which need not be the version
# `pkgs.nodejs` selects at the locked rev; the scripts here use nothing version-specific,
# and CI runs the pinned one, so the divergence is stated rather than hidden.
#
# Resolution is by the version parsed out of the store basename, never by sorting the
# path: a store path starts with a 32-character hash, so `sort -V` on paths orders by
# hash and hands back an arbitrary version. Observed doing exactly that -- node 22.23.3
# over 24.x, and playwright-core 1.63.0 over 1.64.1.
set -uo pipefail

# Newest match by the package's own name and version, printed as the store path.
resolve_one() {
  ls -d ${1} 2>/dev/null \
    | grep -v '\.drv$' \
    | awk 'NF { key = $0; sub(/^\/nix\/store\/[-0-9a-z]{32}-/, "", key); print key "\t" $0 }' \
    | sort -V | tail -1 | cut -f2-
}

NODE_BIN=${TIDESCOPE_NODE:-$(resolve_one '/nix/store/*-nodejs-2*/bin/node')}
# This repo's own build of package-lock.json, if it has ever been built here.
NODEMODS=${TIDESCOPE_NODE_MODULES:-$(resolve_one '/nix/store/*-tidescope-node-modules-*/node_modules')}
if [[ -z $NODEMODS ]]; then
  NODEMODS=$(resolve_one '/nix/store/*-node-modules-*/node_modules')
  [[ -n $NODEMODS ]] && echo "note: using a sibling project's node_modules: ${NODEMODS#/nix/store/}" >&2
fi
DRIVER=${PLAYWRIGHT_ENTRY:-$(resolve_one '/nix/store/*-playwright-core-*/index.mjs')}

missing=0
[[ -x $NODE_BIN ]] || { echo "no node in /nix/store (set TIDESCOPE_NODE)"; missing=1; }
[[ -d $NODEMODS ]] || { echo "no node_modules with esbuild in /nix/store (set TIDESCOPE_NODE_MODULES)"; missing=1; }
[[ -f $DRIVER ]] || { echo "no playwright driver in /nix/store (set PLAYWRIGHT_ENTRY)"; missing=1; }

# The browser registry has to contain the engine we are about to ask for, so a registry
# with only a headless shell, or none at all, is refused here rather than at launch.
ENGINE=${BROWSER:-chromium}
case $ENGINE in
  chromium) pattern='chromium-*/chrome-linux*/chrome' ;;
  firefox)  pattern='firefox-*/firefox/firefox' ;;
  *) pattern='' ;;
esac
BROWSERS=${PLAYWRIGHT_BROWSERS_PATH:-}
if [[ -z $BROWSERS ]]; then
  while IFS= read -r candidate; do
    [[ -n $candidate ]] || continue
    if compgen -G "$candidate/$pattern" >/dev/null 2>&1; then BROWSERS=$candidate; break; fi
  done < <(ls -d /nix/store/*-playwright-browsers 2>/dev/null | grep -v '\.drv$')
fi
[[ -d $BROWSERS ]] || { echo "no playwright browser registry holding a $ENGINE binary (set PLAYWRIGHT_BROWSERS_PATH)"; missing=1; }
(( missing )) && exit 1

export PATH="$(dirname "$NODE_BIN"):$PATH"
export NODE_PATH="$NODEMODS"
export PLAYWRIGHT_ENTRY="$DRIVER"
export PLAYWRIGHT_BROWSERS_PATH="$BROWSERS"
export NODE_NO_WARNINGS=1

echo "store toolchain: $($NODE_BIN --version) · driver ${DRIVER#/nix/store/} · browsers ${BROWSERS#/nix/store/}"
exec "$@"
