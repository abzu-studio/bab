#!/usr/bin/env bash
# Builds what production runs and pushes it to the `release` branch: the built web (dist/) plus the
# PHP API (php/). The hosting pulls that branch into its web folder, so a deploy is: this script, then
# a pull on the server. The branch holds only built files; the source stays on main.
# The build carries the client identities found in identities/ (or BAB_IDENTITIES), so push it to a
# private repository with BAB_RELEASE_REMOTE (a git remote name or URL; default: origin).
set -euo pipefail
cd "$(dirname "$0")/.."
src=$(git rev-parse --short HEAD)
[ -z "$(git status --porcelain)" ] || { echo "Hay cambios sin commit en main; haz commit antes de publicar." >&2; exit 1; }
npm test
npm run build
remote=${BAB_RELEASE_REMOTE:-origin}
echo "Identidades en este build: $(node -e 'console.log(require("./dist/identities.json").map(i=>i.id).join(", ")||"ninguna")')"
out=.release
rm -rf "$out"; git worktree prune
if git fetch -q "$remote" release 2>/dev/null; then git worktree add -q -B release "$out" FETCH_HEAD
else git worktree add -q --orphan -b release "$out"; fi
find "$out" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp -R dist/. "$out/"
cp php/api.php php/bab.php php/wallet.php php/install.php php/backup.php php/.htaccess "$out/"
echo "$src" > "$out/RELEASE"
git -C "$out" add -A
if git -C "$out" diff --cached --quiet; then echo "Nada nuevo que publicar ($src)."; else
  git -C "$out" commit -q -m "Release $src"
  git -C "$out" push -q "$remote" HEAD:release
  echo "Rama release actualizada con $src."
fi
git worktree remove --force "$out"
