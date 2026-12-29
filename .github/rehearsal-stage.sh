#!/bin/sh
# rehearsal-stage.sh <name> <live stage> is shared by deployment and teardown.
if [ "rehearsal_$1" = "${2:-}" ]; then
	echo "A rehearsal cannot use the live stage." >&2
	exit 1
fi
if printf '%s' "$1" | grep -Eq '^[a-z0-9]{1,20}$' && [ "$(printf '%s' "$1" | wc -l)" -eq 0 ]; then
	echo "rehearsal_$1"
else
	echo "A rehearsal's name is 1 to 20 lower-case letters and digits, without rehearsal_." >&2
	exit 1
fi
