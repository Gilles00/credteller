#!/usr/bin/env bash
# Runs once, when the Codespace is made: Node, Python and the packages of the lockfiles.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# Node from nodejs.org, checked against its published list, and pnpm at the version package.json names.
major=$(cat .nvmrc)
file=$(curl -fsSL "https://nodejs.org/dist/latest-v$major.x/SHASUMS256.txt" | grep 'linux-x64.tar.xz')
name=${file##* }
curl -fsSLo "/tmp/$name" "https://nodejs.org/dist/latest-v$major.x/$name"
(cd /tmp && sha256sum -c <<<"$file")
sudo tar -xJf "/tmp/$name" -C /usr/local --strip-components=1
rm "/tmp/$name"
sudo npm install -g --ignore-scripts "$(node -p "require('./package.json').packageManager.split('+')[0]")" supabase@3.6.0
# No install script runs by itself. This one, pnpm's own, only puts the program that came along in the place of a stand-in that
# Turborepo can't start.
sudo node "$(npm root -g)/pnpm/install.js"

# uv brings Python itself.
curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH="$HOME/.local/bin:$PATH"

pnpm install --frozen-lockfile
(cd apps/api && uv sync --locked)
for app in web lender console; do
  [ -f "apps/$app/.env.local" ] || echo "API_ORIGIN=http://127.0.0.1:8000" > "apps/$app/.env.local"
done
pnpm db:start

# The specification, from its private repository.
if [ ! -e docs/mvp-spec/README.md ]; then
  git clone -q https://github.com/Gilles00/credteller-spec.git docs/mvp-spec ||
    echo "The specification isn't here yet: docs/delivery/setup/cloud-development.md, 'When something doesn't work'."
fi
echo "Ready. Next: docs/delivery/setup/cloud-development.md"
