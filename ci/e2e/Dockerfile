# The Linux CI image plus what it takes to drive the real app: a virtual X
# display, WebKitGTK's WebDriver, a clipboard tool, xdotool (to press global shortcuts), and tauri-driver.
FROM promptpro-ci-linux
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y webkit2gtk-driver xvfb xclip xdotool dbus-x11 at-spi2-core python3-gi gir1.2-atspi-2.0 \
  && rm -rf /var/lib/apt/lists/*
RUN cargo install tauri-driver --version 2.0.6 --locked
# Chromium for the Chrome extension workflows. Ubuntu 22.04's chromium is a snap and Chrome for
# Testing has no Linux arm64 build, so use Playwright's Chromium build (the browser only).
RUN npx -y playwright@1.49.1 install --with-deps chromium \
  && ln -s "$(ls -d /root/.cache/ms-playwright/chromium-*/chrome-linux/chrome | head -1)" /usr/local/bin/e2e-chromium
# Terminator, for its right-click menu plugin (W-149). A layer of its own keeps the layers above cached.
RUN apt-get update && apt-get install -y --no-install-recommends terminator \
  && rm -rf /var/lib/apt/lists/*
# A window manager, for the test that a window opened with a hotkey takes the keyboard (W-53). Only that test starts it.
RUN apt-get update && apt-get install -y --no-install-recommends openbox \
  && rm -rf /var/lib/apt/lists/*
