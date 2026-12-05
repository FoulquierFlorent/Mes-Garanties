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
xcodebuild test-without-building -xctestrun "${runfile[0]}" -destination "id=$IPAD_UDID" \
  -parallel-testing-enabled NO -testLanguage fr -testRegion FR -collect-test-diagnostics never \
  -resultBundlePath "$PWD/private.xcresult" > "$PWD/xctest.log" 2>&1 || {
    # Report only fixed, non-identifying milestones. The raw output stays private.
    python3 - <<'PYERR'
import pathlib, re
log = pathlib.Path("xctest.log").read_text(errors="replace")
allowed = "start native-webview staging-sign-in login-configuration email-field password-field enter-address enter-password submit-form authenticated-calendar sign-in-rejected auth-service-unavailable inventory-link demo-household headphones desk-lamp inventory-total save-inventory sign-out".split()
stages = [s for s in re.findall(r"MG_CAPTURE_STAGE=([a-z-]+)", log) if s in allowed]
print("Étapes du simulateur : " + " / ".join(stages))
for label, word in {"configuration cible":"target application path", "démarrage du test":"failed to launch", "installation":"failed to install", "configuration XCTest":"invalid test", "session XCTest":"failed to establish", "clavier":"keyboard focus", "bouton inaccessible":"not hittable", "déconnexion":"Sign-out did not return"}.items():
    if word.lower() in log.lower(): print("Diagnostic : " + label)
PYERR
    exit 1
  }
container="$(xcrun simctl get_app_container "$IPAD_UDID" com.mesgaranties.privatecapture.xctrunner data)"
png="$container/Documents/inventaire-ipad.png"
python3 - "$png" <<'PY'
import struct,sys
with open(sys.argv[1],"rb") as stream:
    header=stream.read(24)
if header[:8] != b"\x89PNG\r\n\x1a\n" or header[12:16] != b"IHDR":
    raise SystemExit("Fichier PNG absent ou incorrect.")
size=struct.unpack(">II", header[16:24])
if size not in {(2064,2752),(2048,2732)}: raise SystemExit("Dimensions iPad incorrectes.")
print("PNG natif, %d × %d pixels. Déconnexion vérifiée." % size)
PY
# Transport only the native PNG, encrypted for this capture's recipient.
openssl cms -encrypt -binary -aes256 -outform DER -in "$png" \
   -out "$RUNNER_TEMP/inventaire-ipad.png.cms" "$GITHUB_WORKSPACE/driver/capture-ipad/retour-public.pem"
