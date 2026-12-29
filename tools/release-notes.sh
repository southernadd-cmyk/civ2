#!/bin/sh
# The "latest" release's notes (release.yml), from its notes so far on stdin:
#   release-notes.sh pc COMMIT      Windows and Linux now of COMMIT
#   release-notes.sh macos COMMIT   macOS now of COMMIT
# The other's commit is kept from the notes so far: the macOS package is
# published on its own, so it may be of an earlier build than the others.
set -eu
[ $# -eq 2 ] && [ -n "$2" ] || { echo "usage: $0 pc|macos COMMIT < NOTES" >&2; exit 2; }
new=$(printf %.7s "$2")
old=$(cat)
# (the first form is of the notes when all three were published together)
both=$(printf '%s\n' "$old" | sed -n 's/^Build of \([0-9a-f]\{7,40\}\) for Windows, Linux.* and macOS.*/\1/p' | head -n 1)
pc=$(printf '%s\n' "$old" | sed -n 's/^- Windows and Linux .*: build of \([0-9a-f]\{7,40\}\).*/\1/p' | head -n 1)
mac=$(printf '%s\n' "$old" | sed -n 's/^- macOS .*: build of \([0-9a-f]\{7,40\}\).*/\1/p' | head -n 1)
pc=${pc:-$both}
mac=${mac:-$both}
case $1 in
pc) pc=$new ;;
macos) mac=$new ;;
*) echo "$0: pc or macos, not $1" >&2; exit 2 ;;
esac

echo 'One program that sets the game up from your copy of Civilization II Multiplayer Gold Edition, with the music from a disc image of its CD, else OpenCiv2'"'"'s own (see README.txt in each).'
echo
if [ -n "$pc" ]; then echo "- Windows and Linux (x86-64): build of $pc"; fi
if [ -z "$mac" ]; then
  echo '- macOS (Apple silicon and Intel): not published yet'
elif [ "$mac" = "$pc" ]; then
  echo "- macOS (Apple silicon and Intel): build of $mac"
else
  echo "- macOS (Apple silicon and Intel): build of $mac, not the same as the others: it is added on its own once built and tested"
fi
