#!/bin/sh
# Installs Kira's connector, or its newest version in place of the one there:
#
#   curl -fsSL https://raw.githubusercontent.com/checkfu/kira/main/apps/connector/install.sh | sh
#
# Into ~/.kira/bin/kira-connector, with herdr-core, which keeps the terminals, if it isn't here yet.
# Until there is a release to fetch, the connector is run from a copy of the repository, which needs
# git and Bun. KIRA_RELEASE_URL points elsewhere (tests).
set -eu

release=${KIRA_RELEASE_URL:-https://github.com/checkfu/kira/releases/latest/download}
bin=$HOME/.kira/bin
copy=$HOME/.kira/connector

say() { printf '%s\n' "$*"; }
fail() { say "kira-connector: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "this needs $1, which is not on this computer"; }

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# Whole or not at all, and never written into the one that is running.
put() {
  chmod 755 "$1"
  mkdir -p "$bin"
  mv -f "$1" "$bin/kira-connector"
}

from_release() {
  case "$(uname -s)" in
    Linux) os=linux ;;
    Darwin) os=macos ;;
    *) fail "the connector runs on macOS and Linux" ;;
  esac
  case "$(uname -m)" in
    x86_64 | amd64) arch=x64 ;;
    arm64 | aarch64) arch=arm64 ;;
    *) fail "there is no connector for $(uname -m)" ;;
  esac
  file=kira-connector-$os-$arch.gz
  want=$(sed -n "s/^\([0-9a-f]\{64\}\)  $file\$/\1/p" "$tmp/sums")
  [ -n "$want" ] || fail "the release has no $file"
  curl -fsSL "$release/$file" -o "$tmp/$file" || fail "could not download $file"
  [ "$(sha256 "$tmp/$file")" = "$want" ] || fail "the download is damaged; try again"
  gunzip -c "$tmp/$file" > "$tmp/kira-connector"
  chmod 755 "$tmp/kira-connector"
  "$tmp/kira-connector" --version >/dev/null 2>&1 || fail "the connector does not run on this computer"
  put "$tmp/kira-connector"
}

from_copy() {
  need git
  command -v bun >/dev/null 2>&1 || fail "this needs Bun, which is not on this computer: see https://bun.sh"
  if [ -d "$copy/.git" ]; then
    git -C "$copy" pull -q --ff-only || fail "could not update $copy"
  else
    git clone -q --depth 1 https://github.com/checkfu/kira "$copy" || fail "could not copy the repository"
  fi
  # what the connector needs, not all of Kira
  (cd "$copy" && bun install --frozen-lockfile --ignore-scripts --filter @kira/connector --omit dev >/dev/null) || fail "could not install what the connector needs"
  printf '#!/bin/sh\nexec bun "%s/apps/connector/src/main.ts" "$@"\n' "$copy" > "$tmp/kira-connector"
  put "$tmp/kira-connector"
}

main() {
  need curl
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  if ! command -v herdr-core >/dev/null 2>&1 && [ ! -x "$HOME/.local/bin/herdr-core" ]; then
    curl -fsSL https://releases.herdr.dev/core/install.sh -o "$tmp/core.sh" || fail "could not download herdr-core"
    sh "$tmp/core.sh" || fail "could not install herdr-core"
  fi
  got=$(curl -sSL -o "$tmp/sums" -w '%{http_code}' "$release/kira-connector.sha256") || fail "could not reach the release"
  case "$got" in
    200) from_release ;;
    404) from_copy ;;
    *) fail "the release could not be read ($got); try again" ;;
  esac
  say "Installed $("$bin/kira-connector" --version) in $bin."
}

# at the end, so a download cut off half way runs nothing
main
