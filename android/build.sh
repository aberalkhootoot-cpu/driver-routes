#!/usr/bin/env bash
# يبني driver-routes.apk من غير Gradle.
# المطلوب (Ubuntu/Debian): sudo apt-get install android-sdk android-sdk-platform-23 dalvik-exchange openjdk-17-jdk
# التوقيع: KEYSTORE=/path/to/release.jks KS_PASS=... ./build.sh
# لو مفيش KEYSTORE بيعمل مفتاح جديد في android/keystore/ (احتفظ بيه: التحديثات لازم تتوقّع بنفس المفتاح).
set -euo pipefail
cd "$(dirname "$0")"

SDK=${ANDROID_SDK:-/usr/lib/android-sdk}
BT=${BUILD_TOOLS:-$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)}
JAR=${ANDROID_JAR:-$SDK/platforms/android-23/android.jar}
OUT=build
KEYSTORE=${KEYSTORE:-keystore/release.jks}
KS_PASS=${KS_PASS:-}

rm -rf "$OUT" && mkdir -p "$OUT"/gen "$OUT"/classes

if [ ! -f "$KEYSTORE" ]; then
  mkdir -p "$(dirname "$KEYSTORE")"
  [ -n "$KS_PASS" ] || KS_PASS=$(head -c 18 /dev/urandom | base64 | tr -d '/+=')
  keytool -genkeypair -keystore "$KEYSTORE" -alias app -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" -dname "CN=Driver Routes" >/dev/null 2>&1
  echo "$KS_PASS" > "$(dirname "$KEYSTORE")/password.txt"
  echo "New signing key: $KEYSTORE (password in $(dirname "$KEYSTORE")/password.txt)"
fi
[ -n "$KS_PASS" ] || KS_PASS=$(cat "$(dirname "$KEYSTORE")/password.txt")

"$BT"/aapt package -f -m -J "$OUT"/gen -M AndroidManifest.xml -S res -I "$JAR"
javac -nowarn --release 8 -classpath "$JAR" -d "$OUT"/classes $(find src "$OUT"/gen -name '*.java') 2>&1 | grep -v "^warning\|^Note" || true
[ -f "$OUT"/classes/com/driverroutes/app/MainActivity.class ]
dalvik-exchange --dex --min-sdk-version=21 --output="$OUT"/classes.dex "$OUT"/classes
"$BT"/aapt package -f -M AndroidManifest.xml -S res -A assets -I "$JAR" -F "$OUT"/unsigned.apk
(cd "$OUT" && "$BT"/aapt add -k unsigned.apk classes.dex >/dev/null)
"$BT"/zipalign -f 4 "$OUT"/unsigned.apk "$OUT"/aligned.apk
"$BT"/apksigner sign --ks "$KEYSTORE" --ks-key-alias app --ks-pass pass:"$KS_PASS" --key-pass pass:"$KS_PASS" \
  --out driver-routes.apk "$OUT"/aligned.apk
"$BT"/apksigner verify driver-routes.apk
echo "Built: $(pwd)/driver-routes.apk"
