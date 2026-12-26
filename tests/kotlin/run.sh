#!/bin/sh
# Phone index reader (Kotlin) vs ExifTool. Needs: npm run build (for .cache/exiftool_lib.gz), tests/e2e/make_fixtures.py, Java.
set -e
KC=${KOTLINC:-/opt/kotlinc-dl/kotlinc/bin/kotlinc}
if [ ! -x "$KC" ]; then
  mkdir -p /opt/kotlinc-dl && curl -sL -o /tmp/kc.zip https://github.com/JetBrains/kotlin/releases/download/v2.0.21/kotlin-compiler-2.0.21.zip
  (cd /opt/kotlinc-dl && unzip -q -o /tmp/kc.zip)
fi
K=android/app/src/main/java/com/yann/photosmeta
"$KC" $K/MetaReader.kt $K/MtsReader.kt $K/Xmp.kt tests/kotlin/ReadFiles.kt -include-runtime -d /tmp/readfiles.jar 2>&1 | grep -iv "picked up" || true
node tests/kotlin/compare.mjs /tmp/readfiles.jar
