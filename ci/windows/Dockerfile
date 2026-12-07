# Cross-compiles for Windows from Linux: clang and lld stand in for the MSVC compiler and linker, and cargo-xwin
# downloads the Microsoft C runtime and Windows SDK headers and libraries on first use (kept in a Docker volume).
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y curl ca-certificates build-essential git file pkg-config clang lld llvm \
  && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - && apt-get install -y nodejs \
  && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable --target x86_64-pc-windows-msvc
ENV PATH=/root/.cargo/bin:$PATH
RUN cargo install cargo-xwin --version 0.24.2 --locked
WORKDIR /src
