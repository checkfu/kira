#!/bin/sh
# kira connect <door URL>
#
# Installs the connector for this machine's platform from the releases, writes
# its sign-in beside the binary, and starts it (launchd on macOS, systemd on
# Linux). Run it again any time: it replaces the old one.
set -eu

DOOR="${1:?Usage: kira connect <door URL>}"
PLATFORM="$(uname -s | tr '[:upper:]' '[:lower:]')-$(uname -m)"
case "$PLATFORM" in
	darwin-arm64 | darwin-x64 | linux-x64) ;;
	*) echo "No connector for $PLATFORM." >&2; exit 1 ;;
esac

BIN_DIR="$HOME/.local/bin"
mkdir -p "$BIN_DIR"

echo "Downloading the connector for $PLATFORM…"
curl -fsSL "$DOOR/api/connector/$PLATFORM" -o "$BIN_DIR/kira-connector"
chmod +x "$BIN_DIR/kira-connector"

echo "Signing in…"
"$BIN_DIR/kira-connector" connect "$DOOR"

case "$(uname -s)" in
	Darwin)
		PLIST="$HOME/Library/LaunchAgents/dev.kira.connector.plist"
		cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
	<key>Label</key><string>dev.kira.connector</string>
	<key>ProgramArguments</key><array><string>$BIN_DIR/kira-connector</string><string>run</string></array>
	<key>RunAtLoad</key><true/>
	<key>KeepAlive</key><true/>
</dict></plist>
EOF
		launchctl bootout "gui/$(id -u)/dev.kira.connector" 2>/dev/null || true
		launchctl bootstrap "gui/$(id -u)" "$PLIST"
		echo "Installed. It runs now, and at login."
		;;
	Linux)
		SERVICE="$HOME/.config/systemd/user/kira-connector.service"
		mkdir -p "$(dirname "$SERVICE")"
		cat > "$SERVICE" <<EOF
[Unit]
Description=Kira connector

[Service]
ExecStart=$BIN_DIR/kira-connector run
Restart=always

[Install]
WantedBy=default.target
EOF
		systemctl --user daemon-reload
		systemctl --user enable --now kira-connector
		echo "Installed. It runs now, and at login."
		;;
esac
