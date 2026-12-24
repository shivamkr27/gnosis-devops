#!/usr/bin/env bash
# A hosted job builds its native architecture. Local release runs default to both.
set -euo pipefail
: "${GITHUB_SHA:?}" "${GITHUB_RUN_ID:?}" "${GITHUB_RUN_ATTEMPT:?}" "${GITHUB_ENV:?}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
umask 077
out="$HOME/gnosis-releases/$GITHUB_SHA-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
mkdir -p "$HOME/gnosis-releases"
mkdir "$out"
for tool in syft trivy cosign docker; do command -v "$tool" >/dev/null; done
docker buildx inspect --bootstrap
trivy fs --scanners secret --exit-code 1 gnosis
trivy config --exit-code 1 --severity HIGH,CRITICAL --format json --output "$out/kubernetes.json" gitops/local
export SYFT_CHECK_FOR_APP_UPDATE=false
arches=(amd64 arm64)
if (( $# )); then
  [[ "$1" == amd64 || "$1" == arm64 ]]
  arches=("$1")
fi
for arch in "${arches[@]}"; do
  for service in api-gateway auth-service content-service progress-service xp-service battle-service notification-service frontend; do
    opts=(--file gnosis/Dockerfile.service --build-arg "SERVICE=$service")
    if [[ "$service" == frontend ]]; then opts=(--file gnosis/Dockerfile.web); fi
    target="$out/$service-$arch"
    image="gnosis5clean-$service:$GITHUB_SHA"
    if (( $# )); then
      # Native hosted builders use the Docker driver, which cannot export to dest.
      docker buildx build --platform "linux/$arch" "${opts[@]}" --provenance=false --tag "$image" --load gnosis
      [[ "$(docker image inspect "$image" --format '{{.Architecture}}')" == "$arch" ]]
      docker image save --output "$target.tar" "$image"
    else
      docker buildx build --platform "linux/$arch" "${opts[@]}" --provenance=false \
        --tag "$image" --output "type=docker,dest=$target.tar" gnosis
    fi
    syft "docker-archive:$target.tar" -o "spdx-json=$target.spdx.json"
    jq -e '.spdxVersion and (.packages | length > 0)' "$target.spdx.json" >/dev/null
    trivy image --input "$target.tar" --scanners vuln,secret --severity HIGH,CRITICAL \
      --exit-code 1 --format json --output "$target.trivy.json"
  done
done
cp gitops/local/{apps.yaml,storage.yaml,kustomization.yaml} "$out/"
# Signed handoff only. An operator verifies the bundle and imports the
# matching architecture's archives into local K3s before a manual sync.
sed "s/REPLACE_WITH_REVIEWED_COMMIT/$GITHUB_SHA/g" gitops/argocd-local.yaml > "$out/argocd-local.yaml"
cd "$out"
printf '%s\n' "$GITHUB_SHA" > revision
sha256sum *.tar > IMAGES.sha256
sha256sum --check IMAGES.sha256
sha256sum IMAGES.sha256 *.json *.yaml revision > SHA256SUMS
printf 'GNOSIS_RELEASE=%s\n' "$out" >> "$GITHUB_ENV"
