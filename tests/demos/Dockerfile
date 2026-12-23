# The end-to-end image plus current Chrome for Testing and Firefox, a window manager and ffmpeg, to record the demo videos (tests/demos/all.sh).
FROM promptpro-ci-e2e
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y openbox ffmpeg xz-utils fonts-inter fonts-noto-core fonts-noto-mono fonts-noto-color-emoji adwaita-icon-theme dmz-cursor-theme x11-utils imagemagick libdbus-glib-1-2 hsetroot && rm -rf /var/lib/apt/lists/*
RUN set -e; V=161.0; cd /opt; B=https://ftp.mozilla.org/pub/firefox/releases/$V; curl -sSfLO $B/linux-aarch64/en-US/firefox-$V.tar.xz; \
  curl -sSfL $B/SHA256SUMS | grep " linux-aarch64/en-US/firefox-$V.tar.xz$" | sed "s# linux-aarch64/en-US/# #" | sha256sum -c -; tar xJf firefox-$V.tar.xz; rm firefox-$V.tar.xz; ln -s /opt/firefox/firefox /usr/local/bin/demo-firefox
RUN PLAYWRIGHT_BROWSERS_PATH=/opt/pw npx -y playwright@latest install --with-deps chromium && ln -s "$(ls /opt/pw/chromium-*/chrome-linux*/chrome | head -1)" /usr/local/bin/demo-chromium
RUN set -e; V=0.37.1; cd /tmp; curl -sSfLO https://github.com/mozilla/geckodriver/releases/download/v$V/geckodriver-v$V-linux-aarch64.tar.gz; tar xzf geckodriver-*.tar.gz -C /usr/local/bin; rm geckodriver-*; geckodriver --version | head -1
