# Shared helper: read one value from .env.production without executing the file as shell code.
envval() {
  grep -E "^$1=" .env.production | tail -1 | cut -d= -f2- | sed -E 's/[[:space:]]+#.*$//; s/^"(.*)"$/\1/; s/[[:space:]]+$//'
}
