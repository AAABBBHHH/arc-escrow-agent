#!/usr/bin/env bash
set -Eeuo pipefail

APP_NAME="${APP_NAME:-arc-escrow}"
PROJECT_DIR="${PROJECT_DIR:-$(pwd)}"
DOMAIN="${DOMAIN:-${APP_DOMAIN:-}}"
APP_PORT="${APP_PORT:-3000}"
NODE_MAJOR="${NODE_MAJOR:-22}"
ENABLE_SSL="${ENABLE_SSL:-true}"
ENABLE_CIRCLE_SYNC="${ENABLE_CIRCLE_SYNC:-true}"
CERTBOT_EMAIL="${CERTBOT_EMAIL:-}"
SYNC_INTERVAL="${SYNC_INTERVAL:-20s}"

SERVICE_NAME="${SERVICE_NAME:-${APP_NAME}.service}"
SYNC_SERVICE_NAME="${SYNC_SERVICE_NAME:-${APP_NAME}-sync.service}"
SYNC_TIMER_NAME="${SYNC_TIMER_NAME:-${APP_NAME}-sync.timer}"

log() {
  printf "\n[%s] %s\n" "$(date '+%F %T')" "$*"
}

fail() {
  printf "\nERROR: %s\n" "$*" >&2
  exit 1
}

require_root() {
  [[ "${EUID}" -eq 0 ]] || fail "Run this script as root."
}

install_system_dependencies() {
  log "Installing system packages"
  apt-get update
  apt-get install -y ca-certificates curl gnupg git nginx certbot python3-certbot-nginx

  if ! command -v node >/dev/null 2>&1 || ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= ${NODE_MAJOR} ? 0 : 1)"; then
    log "Installing Node.js ${NODE_MAJOR}"
    install -d -m 0755 /etc/apt/keyrings
    curl -fsSL "https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key" \
      | gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
    echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" \
      > /etc/apt/sources.list.d/nodesource.list
    apt-get update
    apt-get install -y nodejs
  fi
}

check_project() {
  [[ -n "${DOMAIN}" ]] || fail "DOMAIN or APP_DOMAIN is required."
  [[ -d "${PROJECT_DIR}" ]] || fail "PROJECT_DIR does not exist: ${PROJECT_DIR}"
  [[ -f "${PROJECT_DIR}/package.json" ]] || fail "package.json not found in ${PROJECT_DIR}"
  [[ -f "${PROJECT_DIR}/.env.local" ]] || fail ".env.local not found in ${PROJECT_DIR}"

  chmod 600 "${PROJECT_DIR}/.env.local"
  cd "${PROJECT_DIR}"

  if npm run | grep -q "check-env"; then
    npm run check-env
  fi
}

build_project() {
  log "Installing npm dependencies"
  cd "${PROJECT_DIR}"
  npm ci

  if npm run | grep -q "build"; then
    log "Building application"
    npm run build
  else
    log "No npm build script found; skipping build"
  fi
}

write_app_service() {
  log "Writing systemd app service"
  cat > "/etc/systemd/system/${SERVICE_NAME}" <<EOF
[Unit]
Description=${APP_NAME} web service
After=network.target

[Service]
Type=simple
WorkingDirectory=${PROJECT_DIR}
EnvironmentFile=${PROJECT_DIR}/.env.local
Environment=PORT=${APP_PORT}
ExecStart=/usr/bin/npm start
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

  systemctl daemon-reload
  systemctl enable --now "${SERVICE_NAME}"
}

write_sync_timer() {
  [[ "${ENABLE_CIRCLE_SYNC}" == "true" ]] || return 0
  [[ -f "${PROJECT_DIR}/scripts/sync-circle-transactions.mjs" ]] || {
    log "No sync worker found; skipping ${SYNC_TIMER_NAME}"
    return 0
  }

  log "Writing Circle transaction sync timer"
  cat > "/etc/systemd/system/${SYNC_SERVICE_NAME}" <<EOF
[Unit]
Description=${APP_NAME} Circle transaction reconciliation
After=network.target

[Service]
Type=oneshot
WorkingDirectory=${PROJECT_DIR}
EnvironmentFile=${PROJECT_DIR}/.env.local
ExecStart=/usr/bin/node scripts/sync-circle-transactions.mjs
EOF

  cat > "/etc/systemd/system/${SYNC_TIMER_NAME}" <<EOF
[Unit]
Description=Run ${APP_NAME} Circle transaction reconciliation

[Timer]
OnBootSec=${SYNC_INTERVAL}
OnUnitActiveSec=${SYNC_INTERVAL}
AccuracySec=5s
Unit=${SYNC_SERVICE_NAME}

[Install]
WantedBy=timers.target
EOF

  systemctl daemon-reload
  systemctl enable --now "${SYNC_TIMER_NAME}"
}

write_nginx_site() {
  log "Configuring nginx"
  cat > "/etc/nginx/sites-available/${APP_NAME}" <<EOF
server {
    listen 80;
    server_name ${DOMAIN};

    location / {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_cache_bypass \$http_upgrade;
    }
}
EOF

  ln -sf "/etc/nginx/sites-available/${APP_NAME}" "/etc/nginx/sites-enabled/${APP_NAME}"
  nginx -t
  systemctl reload nginx
}

enable_https() {
  [[ "${ENABLE_SSL}" == "true" ]] || return 0
  [[ -n "${CERTBOT_EMAIL}" ]] || fail "CERTBOT_EMAIL is required when ENABLE_SSL=true."
  log "Requesting HTTPS certificate"
  certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos -m "${CERTBOT_EMAIL}" --redirect
}

health_check() {
  log "Checking site"
  curl -I --max-time 20 "http://${DOMAIN}" || true
  systemctl status "${SERVICE_NAME}" --no-pager || true
  if [[ "${ENABLE_CIRCLE_SYNC}" == "true" ]]; then
    systemctl status "${SYNC_TIMER_NAME}" --no-pager || true
  fi
}

main() {
  require_root
  install_system_dependencies
  check_project
  build_project
  write_app_service
  write_sync_timer
  write_nginx_site
  enable_https
  health_check
}

main "$@"

