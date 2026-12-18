#!/bin/bash
set -eu
cd "$(dirname "$0")/../.."
web=$(mktemp -d)
ln -s "$PWD"/{img,data,getimages.php,getmods.php,NEOScavenger_Debug.swf,tools/layout/index.html,tools/layout/geometry.js,tools/layout/samples/layout.html} "$web/"
ln -s "${RUFFLE_DIR:?Set absolute path to Ruffle web files}" "$web/ruffle"
python3 -m http.server "${PORT:-8765}" -b 127.0.0.1 -d "$web"
