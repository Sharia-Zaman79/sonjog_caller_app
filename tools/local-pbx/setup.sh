#!/bin/bash
# Sonjog Call - LOCAL TEST PBX setup. Development only, never for customers.
#
# Run inside Ubuntu 24.04 (WSL) as root, from Windows:
#   wsl -d Ubuntu-24.04 -u root -- bash "/mnt/e/sonjog/sonjog_caller_app/tools/local-pbx/setup.sh"
#
# Safe to run again: config is rewritten, but existing extension passwords are kept.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ASTERISK_VERSION="1:20.6.0~dfsg+~cs6.13.40431414-2build5"   # Ubuntu 24.04 package, pinned
CRED=/root/sonjog-test-credentials.txt

step() { echo; echo "=== $*"; }

# 1. apt over HTTPS. Plain http:// through mobile networks returned corrupted
#    files ("Hash Sum mismatch"), so use a mirror that serves HTTPS.
step "apt mirror (HTTPS)"
SRC=/etc/apt/sources.list.d/ubuntu.sources
[ -f "$SRC.orig" ] || cp "$SRC" "$SRC.orig"
sed -i -E 's#http://(archive|security)\.ubuntu\.com/ubuntu/?#https://mirrors.edge.kernel.org/ubuntu/#g' "$SRC"
grep -E '^URIs' "$SRC"

# 2. Install Asterisk at the pinned version and hold it.
step "install Asterisk $ASTERISK_VERSION"
export DEBIAN_FRONTEND=noninteractive
APT="apt-get -o Acquire::ForceIPv4=true -o Acquire::Retries=10 -y"
$APT update
$APT install --no-install-recommends \
  "asterisk=$ASTERISK_VERSION" "asterisk-modules=$ASTERISK_VERSION" "asterisk-config=$ASTERISK_VERSION" openssl
apt-mark hold asterisk asterisk-modules asterisk-config

# 3. Config files from this folder. Originals are kept as *.orig.
step "config"
cd /etc/asterisk
for f in http.conf rtp.conf pjsip.conf extensions.conf; do
  [ -f "$f.orig" ] || { [ -f "$f" ] && cp "$f" "$f.orig"; } || true
  sed 's/\r$//' "$HERE/asterisk-conf/$f" > "$f"
done

# chan_sip (deprecated) claims the "sip" WebSocket protocol, so
# res_pjsip_transport_websocket declines to load. We use PJSIP only; IAX is unused.
# The lines must go in the [modules] section, before [global].
[ -f modules.conf.orig ] || cp modules.conf modules.conf.orig
cp modules.conf.orig modules.conf
python3 - <<'PY'
p = "/etc/asterisk/modules.conf"
s = open(p).read()
block = ("; ---- Sonjog local test ----\n"
         "noload => chan_sip.so\n"
         "noload => chan_iax2.so\n\n")
i = s.index("[global]")
open(p, "w").write(s[:i] + block + s[i:])
PY

# 4. Extension passwords: random, generated here, kept only on this machine.
step "passwords"
if [ -f "$CRED" ]; then
  PW1=$(awk '/^1001 password:/{print $3}' "$CRED")
  PW2=$(awk '/^1002 password:/{print $3}' "$CRED")
  echo "keeping existing passwords from $CRED"
else
  PW1=$(openssl rand -hex 12); PW2=$(openssl rand -hex 12)
  printf "LOCAL TEST ONLY\n1001 password: %s\n1002 password: %s\n" "$PW1" "$PW2" > "$CRED"
  chmod 600 "$CRED"
  echo "new passwords written to $CRED"
fi
sed -i "s/__PW1001__/$PW1/; s/__PW1002__/$PW2/" pjsip.conf

# 5. DTLS certificate for media encryption. Self-signed: WebRTC checks the
#    fingerprint in the SDP, not a CA. Kept if it already exists.
step "DTLS certificate"
mkdir -p keys
if [ ! -f keys/asterisk.crt ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
    -keyout keys/asterisk.key -out keys/asterisk.crt -subj "/CN=sonjog-local-test" 2>/dev/null
fi
chown -R asterisk:asterisk keys http.conf rtp.conf pjsip.conf extensions.conf modules.conf
chmod 600 keys/asterisk.key pjsip.conf

# 6. Start and verify.
step "start"
systemctl enable --quiet asterisk
systemctl restart asterisk
sleep 4
asterisk -rx "core show version" | cut -c1-60
asterisk -rx "module show like transport_websocket" | grep -q "Running" \
  && echo "OK  PJSIP WebSocket transport running" \
  || { echo "FAIL  res_pjsip_transport_websocket is not running"; exit 1; }
asterisk -rx "http show status" | grep -q "/ws" \
  && echo "OK  ws://<this PC>:8088/ws" \
  || { echo "FAIL  /ws is not served"; exit 1; }
asterisk -rx "pjsip show endpoints" | grep -E "Endpoint:  10"
echo
echo "Done. Passwords: sudo cat $CRED"
