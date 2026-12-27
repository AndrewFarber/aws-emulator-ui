# The image a container instance runs (ontology: a managed instance runs in a
# container): Debian's official image, by digest, and AWS's .deb of one
# release, checked by its SHA-256. The engine builds it on first use with the
# release and hashes from release.json, the one file naming the release AWS
# Emulator UI supports (scripts/just/dev-bump-emulator.sh moves it).
FROM docker.io/library/debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979

ARG TARGETARCH
ARG EMULATOR_VERSION
ARG SHA256_AMD64
ARG SHA256_ARM64

# curl only fetches the package, and goes again after. Only BuildKit sets
# TARGETARCH: the legacy builder (Debian 12's docker.io, Docker without buildx)
# leaves it empty, and builds for the machine it runs on.
RUN set -eu; \
    arch="${TARGETARCH:-$(dpkg --print-architecture)}"; \
    case "$arch" in \
        amd64) sha="$SHA256_AMD64" ;; \
        arm64) sha="$SHA256_ARM64" ;; \
        *) echo "unsupported architecture: $arch" >&2; exit 1 ;; \
    esac; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates curl; \
    curl -fsSLo /tmp/aws-emulator.deb \
        "https://downloads.aws.com/aws-emulator/packages/aws-emulator/LTS/aws-emulator_${EMULATOR_VERSION}-1_${arch}.deb"; \
    echo "$sha  /tmp/aws-emulator.deb" | sha256sum -c -; \
    apt-get install -y --no-install-recommends /tmp/aws-emulator.deb; \
    apt-get purge -y curl; \
    apt-get autoremove -y; \
    rm -rf /tmp/aws-emulator.deb /var/lib/apt/lists/*; \
    aws-emulator --version

# A home any user can write: the engine runs the container as the person's own
# user on rootful Docker, so the run folder it mounts stays theirs.
RUN mkdir -m 1777 /home/emulator
ENV HOME=/home/emulator \
    EMULATOR_TELEMETRY=off

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
# Executable, with LF line endings, whatever the build context kept: a Windows
# checkout keeps no modes, and one with core.autocrlf would end its lines CRLF
# (.gitattributes asks for LF, but a checkout can ignore it).
RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh
RUN chmod 755 /usr/local/bin/entrypoint.sh
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
