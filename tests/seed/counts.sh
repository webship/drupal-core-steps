#!/usr/bin/env bash
#
# Prints the counts of what the suite touches on the site that
# tests/seed/build-site.sh built (tests/seed/counts.php). CI runs it after the
# build and again after two runs of the suite, and compares the two.
#
#   tests/seed/counts.sh > before.txt
#
# Environment: DRUPAL_SITE_DIR, as in build-site.sh (default: drupal/).

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE_DIR="${DRUPAL_SITE_DIR:-$ROOT/drupal}"

mkdir -p "$SITE_DIR/seed"
cp "$ROOT/tests/seed/counts.php" "$SITE_DIR/seed/counts.php"
cd "$SITE_DIR"
ddev drush php:script seed/counts.php < /dev/null
