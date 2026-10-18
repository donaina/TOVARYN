#!/usr/bin/env bash
set -euo pipefail
# Run on the VPS. Read-only; intentionally omit IPs, environment variables and secrets.
printf 'Architecture: '; uname -m
printf 'OS: '; . /etc/os-release; printf '%s %s\n' "$ID" "$VERSION_ID"
printf 'CPU count: '; nproc
printf 'Memory:\n'; free -h
printf 'Disk:\n'; df -h -x tmpfs -x devtmpfs
printf 'Docker: '; if command -v docker >/dev/null; then docker --version; else printf 'unavailable\n'; fi
printf 'Compose: '; if command -v docker >/dev/null; then docker compose version 2>/dev/null || printf 'unavailable\n'; else printf 'unavailable\n'; fi
printf 'Listening TCP port numbers:\n'; if command -v ss >/dev/null; then ss -ltnH | awk '{split($4,a,":"); print a[length(a)]}' | sort -n -u; else printf 'ss unavailable\n'; fi
