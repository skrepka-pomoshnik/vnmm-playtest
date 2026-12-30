#!/bin/sh
# Run from the Pages checkout with a standalone static build outside it.
# Example: sh update-game.sh an-exam ../dist/an-exam 0.8.0-beta
set -eu
[ "$#" = 3 ] || { echo "usage: $0 an-exam|vnmm BUILD VERSION" >&2; exit 1; }
case "$1" in an-exam|vnmm) ;; *) exit 1;; esac
case "$3" in ''|*[!0-9a-zA-Z.-]*) exit 1;; esac
cd "$(dirname "$0")"
[ -f "$1/index.html" ] && [ -f "$2/index.html" ] && [ -f "$1/release.html" ] || exit 1
case "$(realpath "$2")/" in "$PWD/"*|/) exit 1;; esac
git diff --quiet -- "$1" && git diff --cached --quiet -- "$1" || exit 1
[ -z "$(git ls-files -o --exclude-standard -- "$1")" ] || exit 1
rsync -rc --delete --exclude=.git --exclude=/release.html -- "$2/" "$1/"
sed -i "s|^<body>.*|<body>v$3 <time datetime=\"$(date -u +%F)\">Обновлено $(date -u +%d.%m.%Y)</time>|" "$1/release.html"
git add -A -- "$1"
git diff --cached --stat -- "$1"
