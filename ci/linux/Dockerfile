# Same Ubuntu, packages, Node and Rust as the GitHub "bundle (ubuntu-22.04)" job.
FROM ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
# wget and xdg-utils are for the AppImage step of a release build (ci/linux/release.sh).
RUN apt-get update && apt-get install -y curl ca-certificates build-essential git file pkg-config \
      libwebkit2gtk-4.0-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev \
      libdbus-1-dev libxdo-dev patchelf wget xdg-utils \
  && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs \
  && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable
ENV PATH=/root/.cargo/bin:$PATH
# The dependency audit step reads the RustSec advisory database with this.
RUN cargo install cargo-audit --version 0.23.0 --locked
WORKDIR /src
# The tests of examples/cli run its scripts, which read JSON with jq.
RUN apt-get update && apt-get install -y jq && rm -rf /var/lib/apt/lists/*
