#!/bin/bash
# Double-click to connect the Utility Package to GitHub (one time).
cd "$(dirname "$0")" || exit 1
export PATH="$PWD/tools/bin:$PATH"
xattr -dr com.apple.quarantine tools/bin 2>/dev/null
pause() { echo ""; read -n 1 -s -r -p "$1"; echo ""; }

echo ""
echo "  Connecting the Utility Package to GitHub"
echo "  ----------------------------------------"
echo ""

# git comes with Apple's free command line tools
if ! xcode-select -p >/dev/null 2>&1; then
  echo "  macOS first needs Apple's free command line tools (they include git)."
  echo "  A window will open: click Install and wait for it to finish (a few minutes)."
  echo "  Then double-click \"Set Up GitHub\" again."
  xcode-select --install >/dev/null 2>&1
  pause "Press any key to close."
  exit 0
fi

# GitHub's sign-in tool (gh): use one that's installed, or download the official one into tools/bin (once per Mac;
# tools/bin isn't in the repo, so a Mac that cloned the folder doesn't have it yet)
if ! command -v gh >/dev/null 2>&1; then
  echo "  Getting GitHub's sign-in tool (one time, about 15 MB)..."
  arch=$(uname -m); [ "$arch" = "x86_64" ] && arch=amd64; [ "$arch" = "aarch64" ] && arch=arm64
  tag=$(curl -fsSI https://github.com/cli/cli/releases/latest | tr -d '\r' | sed -n 's#^[Ll]ocation: .*/tag/v\(.*\)$#\1#p' | head -1)
  tmp=$(mktemp -d)
  zip="gh_${tag}_macOS_${arch}.zip"
  base="https://github.com/cli/cli/releases/download/v${tag}"
  if [ -z "$tag" ] || ! curl -fsSL -o "$tmp/$zip" "$base/$zip" || ! curl -fsSL -o "$tmp/sums.txt" "$base/gh_${tag}_checksums.txt"; then
    echo ""; echo "  Couldn't download it. Check the internet connection and double-click \"Set Up GitHub\" again."
    rm -rf "$tmp"; pause "Press any key to close."; exit 1
  fi
  want=$(grep " ${zip}\$" "$tmp/sums.txt" | cut -d' ' -f1); got=$(shasum -a 256 "$tmp/$zip" | cut -d' ' -f1)
  if [ -z "$want" ] || [ "$want" != "$got" ]; then
    echo ""; echo "  The download didn't match GitHub's checksum, so it wasn't used. Try again later."
    rm -rf "$tmp"; pause "Press any key to close."; exit 1
  fi
  ditto -x -k "$tmp/$zip" "$tmp/x" && mkdir -p tools/bin && cp "$(find "$tmp/x" -path '*/bin/gh' -type f | head -1)" tools/bin/gh && chmod +x tools/bin/gh
  xattr -d com.apple.quarantine tools/bin/gh 2>/dev/null
  rm -rf "$tmp"
  if ! tools/bin/gh --version >/dev/null 2>&1; then
    echo ""; echo "  GitHub's sign-in tool didn't start. Try again, or install it from https://cli.github.com"
    pause "Press any key to close."; exit 1
  fi
  echo "  Done: $(tools/bin/gh --version | head -1)"
  echo ""
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "  Step 1 of 2: sign in to GitHub"
  echo ""
  echo "  Below you'll see a one-time code (like ABCD-1234)."
  echo "  Press Enter, and GitHub opens in your browser. Type in the code, then click Authorize."
  echo ""
  if ! gh auth login --hostname github.com --git-protocol https --web; then
    echo ""
    echo "  Sign-in didn't finish. Double-click \"Set Up GitHub\" to try again."
    pause "Press any key to close."
    exit 1
  fi
fi
gh auth setup-git >/dev/null 2>&1
echo ""
echo "  Signed in as: $(gh api user -q .login 2>/dev/null)"
echo ""
if git remote get-url origin >/dev/null 2>&1; then
  echo "  This folder is already connected to $(git remote get-url origin). This Mac can publish now."
else
  echo "  Step 2 of 2: creating your repo and uploading the source"
  echo ""
  ./utility github utility-suite
fi
echo ""
pause "All set. Press any key to close."
