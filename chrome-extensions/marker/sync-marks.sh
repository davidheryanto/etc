#!/bin/sh
# Copies the highlighter from local-viewer: marks.js and marks-store.js whole,
# and the highlighter's rules out of its theme.css into marks.css. Chrome
# cannot load a shared parent directory, so the two extensions duplicate
# rather than share, as single-file does with theme.css. Run this after
# changing the highlighter there.
#
#   ./sync-marks.sh          # copy
#   ./sync-marks.sh --check  # fail if a copy here is out of date
#
# Nothing in this folder should edit the three copies: what a web page needs
# differently is set in host.js (behaviour) and ui.css, page.css (looks).
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
source_dir=$here/../local-viewer
out=$here
[ "${1:-}" = "--check" ] && out=$(mktemp -d) && trap 'rm -rf "$out"' EXIT

for f in marks.js marks-store.js; do
	{
		printf '%s\n%s\n\n' \
			"// DUPLICATED: synced from local-viewer/$f by sync-marks.sh." \
			"// Do not edit here: edit it there and re-run the script."
		cat "$source_dir/$f"
	} >"$out/$f"
done

# The rules between these two comments in theme.css are the highlighter's.
first='/* Highlights and notes (marks.js)'
after='/* Table of contents'
grep -qF "$first" "$source_dir/theme.css" && grep -qF "$after" "$source_dir/theme.css" || {
	echo "theme.css no longer has the two comments the highlighter's rules sit between" >&2
	exit 1
}
{
	printf '%s\n%s\n%s\n\n' \
		"/* DUPLICATED: the highlighter's rules, synced from local-viewer/theme.css" \
		"   by sync-marks.sh. Do not edit here: edit them there and re-run the" \
		"   script. What a web page needs differently goes in ui.css. */"
	awk -v first="$first" -v after="$after" '
		index($0, first) { on = 1 }
		index($0, after) { on = 0 }
		on' "$source_dir/theme.css"
} >"$out/marks.css"

if [ "$out" != "$here" ]; then
	for f in marks.js marks-store.js marks.css; do
		cmp -s "$out/$f" "$here/$f" || { echo "$f is out of date: run ./sync-marks.sh" >&2; exit 1; }
	done
	echo "marks.js, marks-store.js and marks.css match local-viewer"
else
	echo "synced marks.js, marks-store.js and marks.css"
fi
