#!/bin/sh
# Run as an unprivileged user with write access to the release directory only.
set -eu
umask 022
cd "$(dirname "$0")/.."
root=${RELEASE_ROOT:-/var/www/xingyouli/releases}
release=$(mktemp -d "$root/site.XXXXXXXX")
python3 -B -X utf8 scripts/build.py --output "$release"
chmod 755 "$release"
ln -s "$(basename "$release")" "$release.new"
mv -Tf "$release.new" "$root/current"
printf 'Published %s\n' "$release"
