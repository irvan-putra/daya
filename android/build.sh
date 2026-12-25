#!/bin/sh
# Build the Daya test APK without Gradle: aapt2, javac, d8, zipalign, apksigner.
#
#     ANDROID_HOME=/path/to/sdk sh android/build.sh
#
# Needs an SDK with platforms/android-34 and build-tools/34.0.0, and a JDK (11
# or newer). Nothing else: no Gradle, no AndroidX, no dependency downloads.
#
# What goes in: the repository's own docs/ pages, unchanged, copied into assets;
# the shim, the models list and the models screen from android/assets-src. What
# comes out: android/build/daya-v<version>.apk, debug-signed.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/.." && pwd)

: "${ANDROID_HOME:?set ANDROID_HOME to an SDK with platforms/android-34 and build-tools/34.0.0}"
bt="$ANDROID_HOME/build-tools/34.0.0"
aj="$ANDROID_HOME/platforms/android-34/android.jar"
[ -x "$bt/aapt2" ] || { echo "build.sh: no aapt2 in $bt" >&2; exit 1; }
[ -f "$aj" ] || { echo "build.sh: no android.jar in $ANDROID_HOME/platforms/android-34" >&2; exit 1; }

version=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$here/AndroidManifest.xml")
[ -n "$version" ] || { echo "build.sh: no versionName in the manifest" >&2; exit 1; }

out="$here/build"
rm -rf "$out"
mkdir -p "$out/gen" "$out/classes" "$out/dex" "$out/assets/www" "$out/assets/shim"

echo "== assets: the pages, unchanged"
for f in "$repo"/docs/*.html "$repo"/docs/*.css "$repo"/docs/*.js; do
    cp "$f" "$out/assets/www/"
done
cp "$here/assets-src/shim.js" "$out/assets/shim/shim.js"
cp "$here/assets-src/models.json" "$out/assets/shim/models.json"
cp "$here/assets-src/models.html" "$out/assets/models.html"
echo "   $(ls "$out/assets/www" | wc -l) page files, $(du -sk "$out/assets" | cut -f1) kB"

echo "== resources"
"$bt/aapt2" compile --dir "$here/res" -o "$out/res.zip"
"$bt/aapt2" link -o "$out/base.apk" \
    -I "$aj" \
    --manifest "$here/AndroidManifest.xml" \
    -A "$out/assets" \
    --java "$out/gen" \
    --min-sdk-version 24 \
    --target-sdk-version 34 \
    "$out/res.zip"

echo "== java"
find "$here/java" "$out/gen" -name '*.java' > "$out/sources.txt"
javac -source 8 -target 8 -Xlint:-options -bootclasspath "$aj" \
    -d "$out/classes" @"$out/sources.txt" 2>&1 | grep -v 'bootstrap class path' || true
[ -f "$out/classes/com/vanipy/daya/MainActivity.class" ] || { echo "build.sh: javac produced no classes" >&2; exit 1; }

echo "== dex"
find "$out/classes" -name '*.class' > "$out/classes.txt"
"$bt/d8" --lib "$aj" --min-api 24 --output "$out/dex" @"$out/classes.txt"
(cd "$out/dex" && zip -q "$out/base.apk" classes.dex)

echo "== align and sign"
"$bt/zipalign" -f 4 "$out/base.apk" "$out/aligned.apk"

ks="$out/debug.keystore"
if [ ! -f "$ks" ]; then
    keytool -genkeypair -keystore "$ks" -alias androiddebugkey \
        -storepass android -keypass android -keyalg RSA -keysize 2048 -validity 10000 \
        -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
fi
apk="$out/daya-v$version.apk"
"$bt/apksigner" sign --ks "$ks" --ks-pass pass:android --key-pass pass:android \
    --min-sdk-version 24 --out "$apk" "$out/aligned.apk"
"$bt/apksigner" verify --print-certs "$apk" | head -4

echo "== done"
ls -l "$apk"
echo "   size: $(du -k "$apk" | cut -f1) kB"
