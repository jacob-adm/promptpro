#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

HOST_BIN="${REPO_ROOT}/src-tauri/target/debug/promptpro-host"
if [[ ! -f "${HOST_BIN}" ]]; then
  echo "Building promptpro-host binary..."
  (cd "${REPO_ROOT}/src-tauri" && cargo build --bin promptpro-host)
fi

# Registers the debug host for development. An installed PromptPro registers its own host on start.
# The extension ID is fixed by the "key" in chrome-extension/manifest.json (see src-tauri/src/native_host.rs).
EXTENSION_ID="${1:-$(sed -n 's/^pub const EXTENSION_ID: &str = "\([a-p]*\)";/\1/p' "${REPO_ROOT}/src-tauri/src/native_host.rs")}"

HOST_NAME="com.promptpro.host"

if [[ "$(uname -s)" == "Darwin" ]]; then
  TARGET_DIR="${HOME}/Library/Application Support/Google/Chrome/NativeMessagingHosts"
elif [[ "$(uname -s)" == "Linux" ]]; then
  TARGET_DIR="${HOME}/.config/google-chrome/NativeMessagingHosts"
else
  echo "Unsupported OS: $(uname -s)"
  exit 1
fi

mkdir -p "${TARGET_DIR}"
MANIFEST_PATH="${TARGET_DIR}/${HOST_NAME}.json"

cat <<EOF > "${MANIFEST_PATH}"
{
  "name": "${HOST_NAME}",
  "description": "PromptPro OS & Browser Native Messaging Host",
  "path": "${HOST_BIN}",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://${EXTENSION_ID}/"
  ]
}
EOF

chmod 755 "${HOST_BIN}"
chmod 644 "${MANIFEST_PATH}"

echo "PromptPro Native Host installed successfully!"
echo "Manifest: ${MANIFEST_PATH}"
echo "Binary:   ${HOST_BIN}"
