#!/bin/bash
#
# publish-lattice-packages.sh
#
# Bumps the version across every @the-lattice-way/* package in this repo,
# builds the workspace via turbo, and publishes each package to the public npm
# registry under the @the-lattice-way scope.
#
# Usage:
#   ./scripts/publish-lattice-packages.sh [--dry-run] [--skip-build] [--skip-publish]
#
# Options:
#   --dry-run       Show what would be done without making changes
#   --skip-build    Skip the build step (useful if already built)
#   --skip-publish  Skip publishing to the registry
#   --major         Increment major version instead of patch
#   --minor         Increment minor version instead of patch
#   --no-bump       Publish the current version without incrementing
#

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

# Default options
DRY_RUN=false
SKIP_BUILD=false
SKIP_PUBLISH=false
NO_BUMP=false
INCREMENT_TYPE="patch"

# Parse arguments
while [[ $# -gt 0 ]]; do
  case $1 in
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --skip-build)
      SKIP_BUILD=true
      shift
      ;;
    --skip-publish)
      SKIP_PUBLISH=true
      shift
      ;;
    --major)
      INCREMENT_TYPE="major"
      shift
      ;;
    --minor)
      INCREMENT_TYPE="minor"
      shift
      ;;
    --no-bump)
      NO_BUMP=true
      shift
      ;;
    *)
      echo -e "${RED}Unknown option: $1${NC}"
      exit 1
      ;;
  esac
done

# Public npm registry
NPM_REGISTRY="https://registry.npmjs.org/"

# Lattice packages in dependency order.
#
# This is the publish order: each entry depends only on packages listed above
# it. Keep it in sync with packages/*/package.json. See CLAUDE.md and
# docs/lattice-framework.md for the dependency graph.
LATTICE_PACKAGES=(
  # Foundations: lattice-core depends on the LLM primitive and the
  # subscription bus, so those two publish first.
  "lattice-llm"
  "lattice-subscriptions"
  "lattice-core"
  "lattice-react"
  # HTTP runtime client (browser → server-side runtime); depends only on core
  "lattice-client"
  # LLM adapters
  "lattice-llm-anthropic"
  "lattice-llm-openai"
  "lattice-llm-bedrock"
  # Lock adapters
  "lattice-locks-redis"
  # Persistence providers
  "lattice-persistence-local"
  "lattice-persistence-azure-storage"
  "lattice-persistence-azure-sql"
  # Service adapters
  "lattice-service-ai-adapter"
  "lattice-service-cli-adapter"
  "lattice-service-hono-adapter"
  "lattice-service-mcp-adapter"
  "lattice-mcp-client"
  # Multi-app namespace composition over the four service adapters — must
  # publish after all of them (depends on core + ai/cli/hono/mcp adapters).
  "lattice-service-composer"
  # Config CLI
  "lattice-cli"
  # Test utilities — publish last since it re-exports everything
  "lattice-testing"
)

# Function to get current version from package.json
get_version() {
  local pkg_dir="$1"
  node -p "require('$ROOT_DIR/packages/$pkg_dir/package.json').version"
}

# Function to increment version
increment_version() {
  local version="$1"
  local type="$2"

  IFS='.' read -r major minor patch <<< "$version"

  case $type in
    major)
      major=$((major + 1))
      minor=0
      patch=0
      ;;
    minor)
      minor=$((minor + 1))
      patch=0
      ;;
    patch)
      patch=$((patch + 1))
      ;;
  esac

  echo "$major.$minor.$patch"
}

# Function to update version in package.json
update_version() {
  local pkg_dir="$1"
  local new_version="$2"
  local pkg_json="$ROOT_DIR/packages/$pkg_dir/package.json"

  if [ "$DRY_RUN" = true ]; then
    echo -e "  ${YELLOW}[DRY-RUN]${NC} Would update $pkg_dir to version $new_version"
    return
  fi

  node -e "
    const fs = require('fs');
    const pkg = require('$pkg_json');
    pkg.version = '$new_version';
    fs.writeFileSync('$pkg_json', JSON.stringify(pkg, null, 2) + '\n');
  "

  echo -e "  ${GREEN}Updated${NC} $pkg_dir to version $new_version"
}

# Build the whole workspace via turbo. Turbo handles dependency ordering, so
# we only need to invoke it once rather than iterating over each package.
build_all() {
  if [ "$SKIP_BUILD" = true ]; then
    echo -e "  ${YELLOW}[SKIP]${NC} Build skipped"
    return
  fi

  if [ "$DRY_RUN" = true ]; then
    echo -e "  ${YELLOW}[DRY-RUN]${NC} Would run 'pnpm build' at repo root"
    return
  fi

  echo -e "  ${BLUE}Building${NC} workspace via turbo..."
  cd "$ROOT_DIR"
  pnpm build
  echo -e "  ${GREEN}Built${NC} workspace"
}

# Publish a single package to the npm registry
publish_package() {
  local pkg_dir="$1"
  local new_version="$2"

  if [ "$SKIP_PUBLISH" = true ]; then
    echo -e "  ${YELLOW}[SKIP]${NC} Publish skipped for $pkg_dir"
    return
  fi

  if [ "$DRY_RUN" = true ]; then
    echo -e "  ${YELLOW}[DRY-RUN]${NC} Would publish $pkg_dir@$new_version"
    return
  fi

  echo -e "  ${BLUE}Publishing${NC} $pkg_dir@$new_version to npm..."
  cd "$ROOT_DIR/packages/$pkg_dir"

  # pnpm publish resolves workspace:* to the concrete version inside the
  # tarball at pack time — the source package.json is never mutated.
  # --no-git-checks because version bumps leave the tree dirty during this run.
  # publishConfig in each package.json sets public access and the npm registry.
  pnpm publish --no-git-checks --registry="$NPM_REGISTRY"

  echo -e "  ${GREEN}Published${NC} $pkg_dir@$new_version"
}

main() {
  echo -e "${BLUE}========================================${NC}"
  echo -e "${BLUE}  Lattice Packages Version & Publish${NC}"
  echo -e "${BLUE}========================================${NC}"
  echo ""

  local current_version
  current_version=$(get_version "lattice-core")
  local new_version

  if [ "$NO_BUMP" = true ]; then
    new_version="$current_version"
  else
    new_version=$(increment_version "$current_version" "$INCREMENT_TYPE")
  fi

  echo -e "Current version: ${YELLOW}$current_version${NC}"
  if [ "$NO_BUMP" = true ]; then
    echo -e "Publish version: ${GREEN}$new_version${NC} (no bump)"
  else
    echo -e "New version:     ${GREEN}$new_version${NC}"
    echo -e "Increment type:  ${BLUE}$INCREMENT_TYPE${NC}"
  fi
  echo ""

  if [ "$DRY_RUN" = true ]; then
    echo -e "${YELLOW}DRY RUN MODE - No changes will be made${NC}"
    echo ""
  fi

  # Step 1: Update versions (skip if --no-bump)
  if [ "$NO_BUMP" = true ]; then
    echo -e "${BLUE}Step 1: Skipping version bump (--no-bump)${NC}"
  else
    echo -e "${BLUE}Step 1: Updating package versions${NC}"
    for pkg in "${LATTICE_PACKAGES[@]}"; do
      update_version "$pkg" "$new_version"
    done
  fi
  echo ""

  # Step 2: Build via turbo
  echo -e "${BLUE}Step 2: Building workspace${NC}"
  build_all
  echo ""

  # Step 3: Publish in dependency order
  echo -e "${BLUE}Step 3: Publishing packages to npm${NC}"

  if [ "$SKIP_PUBLISH" = false ] && [ "$DRY_RUN" = false ]; then
    if ! npm whoami --registry="$NPM_REGISTRY" > /dev/null 2>&1; then
      echo -e "${RED}ERROR: Not logged in to npm${NC}"
      echo -e "Please log in first:"
      echo -e "  1. Run: npm login --registry=$NPM_REGISTRY"
      echo -e "  2. Use an npm account that can publish to the @the-lattice-way scope"
      echo -e "     (a member of the the-lattice-way npm organization)"
      exit 1
    fi
    echo -e "  ${GREEN}Authenticated${NC} to npm as $(npm whoami --registry="$NPM_REGISTRY")"
  fi

  for pkg in "${LATTICE_PACKAGES[@]}"; do
    publish_package "$pkg" "$new_version"
  done
  echo ""

  echo -e "${GREEN}========================================${NC}"
  if [ "$DRY_RUN" = true ]; then
    echo -e "${YELLOW}DRY RUN COMPLETE${NC}"
    echo -e "Run without --dry-run to apply changes"
  else
    echo -e "${GREEN}SUCCESS!${NC}"
    echo -e "All lattice packages updated to version ${GREEN}$new_version${NC}"
  fi
  echo -e "${GREEN}========================================${NC}"
}

main
