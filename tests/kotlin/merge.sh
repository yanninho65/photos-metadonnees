#!/bin/sh
# DirMerge.kt on real files. Needs kotlinc (downloaded by run.sh) and Java.
set -e
KC=${KOTLINC:-/opt/kotlinc-dl/kotlinc/bin/kotlinc}
"$KC" android/app/src/main/java/com/yann/photosmeta/DirMerge.kt tests/kotlin/Merge.kt -include-runtime -d /tmp/merge.jar 2>&1 | grep -iv "picked up" || true
java -cp /tmp/merge.jar MergeKt
