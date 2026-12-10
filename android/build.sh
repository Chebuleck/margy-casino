#!/bin/sh
set -e
here=$(cd "$(dirname "$0")" && pwd)
export JAVA_HOME="${JAVA_HOME:-$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")}"
export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
cd "$here"
./gradlew -q :app:assembleRelease
version=$(grep -o 'versionName = "[^"]*"' app/build.gradle.kts | cut -d'"' -f2)
out="$here/build"
mkdir -p "$out"
cp app/build/outputs/apk/release/app-release-unsigned.apk "$out/sloty67-$version-unsigned.apk"
if [ -n "${KEYSTORE:-}" ]; then
  tools="$ANDROID_HOME/build-tools/35.0.0"
  "$tools/zipalign" -f 4 "$out/sloty67-$version-unsigned.apk" "$out/sloty67-$version-aligned.apk"
  "$tools/apksigner" sign --ks "$KEYSTORE" --ks-key-alias "${KEY_ALIAS:-sloty67}" --ks-pass env:KEYSTORE_PASS --key-pass env:KEY_PASS "$out/sloty67-$version-aligned.apk"
  mv "$out/sloty67-$version-aligned.apk" "$out/sloty67-$version.apk"
  echo "$out/sloty67-$version.apk"
else
  echo "$out/sloty67-$version-unsigned.apk"
fi
