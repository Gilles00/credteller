# The cloud computer that CredTeller is developed on (GitHub Codespaces). Nothing here is needed on a laptop.
FROM mcr.microsoft.com/devcontainers/base:ubuntu-24.04

# Postgres, for the database tests, and Chrome, for the browser tests. Both from their makers' own package sources.
RUN set -eux; \
    install -d /etc/apt/keyrings; \
    curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /etc/apt/keyrings/postgresql.asc; \
    echo "deb [signed-by=/etc/apt/keyrings/postgresql.asc] https://apt.postgresql.org/pub/repos/apt noble-pgdg main" \
      > /etc/apt/sources.list.d/postgresql.list; \
    curl -fsSL https://dl.google.com/linux/linux_signing_key.pub -o /etc/apt/keyrings/google.asc; \
    echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/google.asc] https://dl.google.com/linux/chrome/deb/ stable main" \
      > /etc/apt/sources.list.d/google-chrome.list; \
    apt-get update; \
    apt-get install -y --no-install-recommends postgresql-17 postgresql-17-cron postgresql-17-pgtap google-chrome-stable; \
    rm -rf /var/lib/apt/lists/*
