#!/bin/bash
set -eu
cd "$(dirname "$0")/../.."
web=$(mktemp -d)
python3 tools/layout/samples-fixed/report.py > "$web/layout.html"
ln -s "$PWD"/{img,data,getimages.php,getmods.php,NEOScavenger_Debug.swf,tools/layout/index.html,tools/layout/geometry.js} "$web/"
if [[ ${LONGRUN:-0} == 1 ]]; then
    : "${PROBE_OUT:?Set the long-run event build path}"
    ln -sfn "$(realpath "$PROBE_OUT")" "$web/NEOScavenger_Debug.swf"
    # Give Ruffle time to initialize the full map on CPU-rendered machines.
    sed 's/load({url/load({maxExecutionDuration:600,url/' tools/layout/index.html > "$web/longrun.html"
elif [[ ${CONSOLE:-0} == 1 ]]; then
    : "${PROBE_OUT:?Set the console build path}"
    ln -sfn "$(realpath "$PROBE_OUT")" "$web/NEOScavenger_Debug.swf"
    rm "$web/index.html"
    sed '/<div id="game"><\/div>/a <script src="console.js"></script>' tools/layout/index.html > "$web/index.html"
    ln -s "$PWD/tools/layout/console/console.js" "$web/console.js"
fi
ln -s "${RUFFLE_DIR:?Set absolute path to Ruffle web files}" "$web/ruffle"
python3 -m http.server "${PORT:-8765}" -b 127.0.0.1 -d "$web"
