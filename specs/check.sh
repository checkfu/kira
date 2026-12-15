#!/bin/bash
# specs/check.sh <tla2tools.jar>: the spec holds, and each broken variant of it does not. A variant
# that passes means the spec no longer sees what it is there to catch.
set -u
jar=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
cd "$(dirname "$0")" || exit 1
states=$(mktemp -d)
failed=0
# two workers, not every core: it runs on computers people are using
tlc() {
	java -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers 2 -metadir "$states" -config "$1" WaitingDelivery.tla
}
echo "== WaitingDelivery.cfg: must hold"
tlc WaitingDelivery.cfg || failed=1
for variant in broken/*.cfg; do
	said=$(tlc "$variant")
	code=$?
	# 12 is TLC's answer for an invariant that does not hold; any other is a spec it could not check
	if [ "$code" = 12 ]; then
		echo "== $variant: caught: $(grep -m1 'is violated' <<< "$said")"
	else
		echo "== $variant: NOT caught (TLC answered $code)"
		echo "$said" | tail -20
		failed=1
	fi
done
exit "$failed"
