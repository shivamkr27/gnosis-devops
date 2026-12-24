#!/usr/bin/env bash
set -euo pipefail
arch=$1
case "$arch:$(uname -m)" in
  amd64:x86_64)
    platform=64bit
    trivy=c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6
    syft=8bf6b1b9f1cd0b9eaca595f8f4b45f5d2815850a5b0f78d31fac0023772d24e8
    cosign=51c91de4d1a42872db0067b48518175e8cb08f6c1d53c21bdc8cb1c552f53afe ;;
  arm64:aarch64)
    platform=ARM64
    trivy=fd74c0251b136a68532f1cdbe38c3a52c2da1b4f11b0b81f643babfbc36ca595
    syft=3d9c44f7ce58599d3bd81461dfec1db79d0df5590485376831b079896448b1e2
    cosign=c84ae4e7cf6e53144927a255cc74f160d737d916332d2e78eec681ec33b90977 ;;
  *) exit 1 ;;
esac
cd "$(mktemp -d "${RUNNER_TEMP:?}/tools.XXXXXXXX")"
fetch() {
  curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 "https://github.com/$1" -o "$2"
  printf '%s  %s\n' "$3" "$2" | sha256sum --check
}
fetch "aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-$platform.tar.gz" trivy.tar.gz "$trivy"
fetch "anchore/syft/releases/download/v1.58.0/syft_1.58.0_linux_$arch.tar.gz" syft.tar.gz "$syft"
fetch "sigstore/cosign/releases/download/v3.1.7/cosign-linux-$arch" cosign "$cosign"
tar -xzf trivy.tar.gz trivy
tar -xzf syft.tar.gz syft
chmod 755 trivy syft cosign
echo "$PWD" >> "${GITHUB_PATH:?}"
