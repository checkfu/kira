#!/bin/sh
# rehearsal-stage.sh <name>: the stage a rehearsal's name stands for, or a refusal. What it prints
# always starts with rehearsal_, so no name given to it can be the live board's stage.
if printf '%s' "$1" | grep -Eq '^[a-z0-9]{1,20}$' && [ "$(printf '%s' "$1" | wc -l)" -eq 0 ]; then
	echo "rehearsal_$1"
else
	echo "A rehearsal's name is 1 to 20 lower-case letters and digits, without rehearsal_." >&2
	exit 1
fi
