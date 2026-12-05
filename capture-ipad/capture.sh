#!/bin/bash
set -euo pipefail
umask 077
cd "$RUNNER_TEMP/capture-ui"
# Supply the two-line environment secret to the UI test runner only.
# Keep the XCTest run configuration, results, diagnostics and console private.
python3 - <<'PY'
import hashlib, os, pathlib, plistlib
address, sep, password = os.environ["DEMO_LOGIN"].partition("\n")
address = address.strip().lower()
expected = "2d5d4be2c789416c0fd409cb7ad85622e383995b7bad8032d6c8dc29044cdbc0"
if not sep or hashlib.sha256(address.encode()).hexdigest() != expected or not password or "\n" in password.rstrip("\r\n"):
    raise SystemExit("Adresse de démonstration ou format du secret incorrect.")
password = password.rstrip("\r\n")
runs = list(pathlib.Path("build/Build/Products").glob("*.xctestrun"))
if len(runs) != 1:
    raise SystemExit("Configuration XCTest introuvable.")
config = plistlib.loads(runs[0].read_bytes())
if "TestConfigurations" in config:
    targets = [target for group in config["TestConfigurations"] for target in group["TestTargets"]]
else:
    targets = [t for k,t in config.items() if not k.startswith("__") and isinstance(t,dict)]
if len(targets) != 1 or not targets[0].get("IsUITestBundle"):
    raise SystemExit("Cible XCTest inattendue.")
targets[0]["UITargetAppPath"] = os.environ["SIM_APP"]
targets[0].setdefault("EnvironmentVariables", {}).update(DEMO_ADDRESS=address, DEMO_PASSWORD=password)
runs[0].write_bytes(plistlib.dumps(config))
PY
unset DEMO_LOGIN
runfile=(build/Build/Products/*.xctestrun)
test_status=0
xcodebuild test-without-building -xctestrun "${runfile[0]}" -destination "id=$IPAD_UDID" \
  -parallel-testing-enabled NO -testLanguage fr -testRegion FR -collect-test-diagnostics never \
  -resultBundlePath "$PWD/private.xcresult" > "$PWD/xctest.log" 2>&1 || test_status=$?
# Only emit fixed stage names. Screenshots attached by Xcode itself are never delivered.
python3 - <<'PYLOG'
from pathlib import Path
import re
allowed = set("start native-webview staging-sign-in login-configuration email-field password-field enter-address enter-password submit-form authenticated-calendar sign-in-rejected auth-service-unavailable inventory-link demo-household headphones desk-lamp inventory-total save-inventory inventory-written sign-out signed-out sign-out-screen-unconfirmed".split())
stages = [s for s in re.findall(r"MG_CAPTURE_STAGE=([a-z-]+)", Path("xctest.log").read_text(errors="replace")) if s in allowed]
print("Étapes du simulateur : " + " / ".join(stages))
PYLOG
container="$(xcrun simctl get_app_container "$IPAD_UDID" com.mesgaranties.privatecapture.xctrunner data 2>/dev/null || true)"
png="$PWD/inventaire-ipad.png"
if [[ -n "$container" && -f "$container/Documents/inventaire-ipad.png" ]]; then
  cp "$container/Documents/inventaire-ipad.png" "$png"
else
  xcrun xcresulttool export attachments --path "$PWD/private.xcresult" --output-path "$PWD/private-attachments" >/dev/null
  python3 - <<'PYIMAGE'
import json, pathlib, shutil
root = pathlib.Path("private-attachments")
groups = json.loads((root / "manifest.json").read_text())
names = [a["exportedFileName"] for group in groups for a in group.get("attachments", [])
         if a.get("suggestedHumanReadableName", "").startswith("MG-Inventory-Only")
         and a.get("exportedFileName", "").lower().endswith(".png")]
if len(names) != 1 or pathlib.Path(names[0]).name != names[0]:
    raise SystemExit("Capture authentifiée absente.")
shutil.copyfile(root / names[0], "inventaire-ipad.png")
PYIMAGE
fi
python3 - "$png" <<'PYPNG'
import struct,sys
with open(sys.argv[1],"rb") as stream:
    header=stream.read(24)
if header[:8] != b"\x89PNG\r\n\x1a\n" or header[12:16] != b"IHDR":
    raise SystemExit("Fichier PNG absent ou incorrect.")
size=struct.unpack(">II", header[16:24])
if size not in {(2064,2752),(2048,2732)}: raise SystemExit("Dimensions iPad incorrectes.")
print("PNG natif, %d × %d pixels." % size)
PYPNG
if [[ "$test_status" != 0 ]]; then
  echo 'XCTest signale un incident ; l’image dédiée a été récupérée. Effacement intégral requis.'
fi
# Transport only the native PNG, encrypted for this capture's recipient.
openssl cms -encrypt -binary -aes256 -outform DER -in "$png" \
   -out "$RUNNER_TEMP/inventaire-ipad.png.cms" "$GITHUB_WORKSPACE/driver/capture-ipad/retour-public.pem"
