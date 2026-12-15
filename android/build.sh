#!/usr/bin/env bash
# Android SDK platform 34 and recent Build Tools (aapt, d8, zipalign, apksigner).
# Set KEYSTORE and KS_PASS to sign an update with the established release key.
set -euo pipefail
cd "$(dirname "$0")"

SDK=${ANDROID_SDK:-${ANDROID_HOME:-/usr/lib/android-sdk}}
BT=${BUILD_TOOLS:-$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)}
JAR=${ANDROID_JAR:-$SDK/platforms/android-34/android.jar}
OUT=build
KEYSTORE=${KEYSTORE:-keystore/release.jks}
KS_PASS=${KS_PASS:-}
APP_ID=${APP_ID:-com.driverroutes.app}
APK_OUTPUT=${APK_OUTPUT:-driver-routes.apk}

[[ $APP_ID =~ ^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$ ]]
rm -rf "$OUT"
mkdir -p "$OUT/gen" "$OUT/classes"
sed "s/package=\"com.driverroutes.app\"/package=\"$APP_ID\"/; s/android:authorities=\"com.driverroutes.app.photos\"/android:authorities=\"$APP_ID.photos\"/" AndroidManifest.xml > "$OUT/AndroidManifest.xml"
if [ "$APP_ID" != com.driverroutes.app ]; then
  sed -i 's|@string/app_name|@string/tracking_app_name|' "$OUT/AndroidManifest.xml"
fi
if [ ! -f "$KEYSTORE" ]; then
  mkdir -p "$(dirname "$KEYSTORE")"
  [ -n "$KS_PASS" ] || KS_PASS=$(openssl rand -hex 20)
  keytool -genkeypair -keystore "$KEYSTORE" -alias app -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" -dname "CN=Driver Routes" >/dev/null 2>&1
  (umask 077; printf '%s\n' "$KS_PASS" > "$(dirname "$KEYSTORE")/password.txt")
fi
[ -n "$KS_PASS" ] || KS_PASS=$(cat "$(dirname "$KEYSTORE")/password.txt")

"$BT"/aapt package -f -m --custom-package com.driverroutes.app -J "$OUT/gen" -M "$OUT/AndroidManifest.xml" -S res -I "$JAR"
mapfile -d '' -t java_files < <(find src "$OUT/gen" -name '*.java' -print0)
javac --release 8 -classpath "$JAR" -d "$OUT/classes" "${java_files[@]}"
mapfile -d '' -t classes < <(find "$OUT/classes" -name '*.class' -print0)
"$BT"/d8 --min-api 21 --lib "$JAR" --output "$OUT" "${classes[@]}"
"$BT"/aapt package -f -M "$OUT/AndroidManifest.xml" -S res -A assets -I "$JAR" -F "$OUT/unsigned.apk"
(cd "$OUT" && "$BT"/aapt add -k unsigned.apk classes.dex >/dev/null)
"$BT"/zipalign -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
export KS_PASS
"$BT"/apksigner sign --ks "$KEYSTORE" --ks-key-alias app --ks-pass env:KS_PASS --key-pass env:KS_PASS \
  --out "$APK_OUTPUT" "$OUT/aligned.apk"
"$BT"/apksigner verify "$APK_OUTPUT"
echo "Built: $APK_OUTPUT"
