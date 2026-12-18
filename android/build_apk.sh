#!/bin/bash
# Builds MirrorFeed.apk without Android Studio or Gradle: aapt2 + javac + d8 + apksigner.
# Needs: a JDK (javac, keytool) and the Android SDK command-line tools with platform android-34 and build-tools 34.0.0.
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_SDK_ROOT:-$HOME/android-sdk}"
BT="$SDK/build-tools/34.0.0"
JAR="$SDK/platforms/android-34/android.jar"
[ -f "$JAR" ] || { echo "android.jar not found in $SDK"; exit 1; }

rm -rf build && mkdir -p build/compiled build/classes build/dex build/assets/mirror
# the pages that go into the app (the same files as the web app)
rsync -a --exclude='*.md' ../extension/mirror/ build/assets/mirror/
rm -f build/assets/mirror/sw.js
printf 'window.MIRROR_CONFIG = { apiBase: null };\nwindow.MIRROR_NATIVE = true;\n' > build/assets/mirror/config.js
# offline demo with the same posts and study as the researcher dashboard
python3 make_demo.py build/assets/mirror
cat build/assets/mirror/demo.js >> build/assets/mirror/config.js && rm build/assets/mirror/demo.js
# for the real study: SERVER_URL=https://... ./build_apk.sh  opens that server at once, without asking
printf '%s' "${SERVER_URL:-}" > build/assets/server.txt

"$BT/aapt2" compile --dir res -o build/compiled
"$BT/aapt2" link -o build/base.apk -I "$JAR" --manifest AndroidManifest.xml \
  --min-sdk-version 24 --target-sdk-version 34 --version-code 4 --version-name 0.4.0 \
  -A build/assets build/compiled/*.flat
javac -source 8 -target 8 -Xlint:-options -bootclasspath "$JAR" -d build/classes $(find src -name '*.java')
"$BT/d8" --lib "$JAR" --min-api 24 --output build/dex $(find build/classes -name '*.class')
(cd build/dex && zip -q -j ../base.apk classes.dex)
"$BT/zipalign" -f -p 4 build/base.apk build/aligned.apk

# a signing key for this app (made once, keep it: later updates must be signed with the same key)
if [ ! -f mirrorfeed.keystore ]; then
  PASS=$(python3 -c "import secrets,string;print(''.join(secrets.choice(string.ascii_letters+string.digits) for _ in range(24)))")
  echo "$PASS" > keystore.pass; chmod 600 keystore.pass
  keytool -genkeypair -keystore mirrorfeed.keystore -alias mirror -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$PASS" -keypass "$PASS" -dname "CN=Mirror Feed, O=Mirror Feed study" >/dev/null 2>&1
fi
PASS=$(cat keystore.pass)
"$BT/apksigner" sign --ks mirrorfeed.keystore --ks-pass "pass:$PASS" --key-pass "pass:$PASS" --out MirrorFeed.apk build/aligned.apk
"$BT/apksigner" verify --print-certs MirrorFeed.apk > build/verify.txt; head -3 build/verify.txt
ls -la MirrorFeed.apk
