#!/usr/bin/env bash
#
# The single deploy path for peptideeinkaufen.de. Run on the server as root:
#
#   bash /srv/peptides/repo/deploy/deploy.sh <commit-sha>
#
# Per AGENTS.md: one scripted path, a specific locally verified commit SHA that
# is on origin/main, a server-side lock held for the whole run. Do not run git
# or systemctl against the app by hand alongside this.
#
# Builds into /srv/peptides/releases/<sha> and repoints the `current` symlink,
# so a failed build never touches the running release and a rollback is just
# this script with an older SHA.
#
# Expected durations (2-4 vCPU Hetzner box, warm npm cache). If output stalls
# well past these, inspect the lock and the service rather than waiting:
#
#   npm ci + medusa build ..... 4-9 min   (first run: up to 15)
#   release npm install ....... 1-3 min
#   database migrations ....... 5-30 s
#   Medusa healthy ............ 20-60 s
#   storefront build .......... 2-4 min
#   IndexNow ping ............. under 5 s (skips unless INDEXNOW_KEY is set)
#   total ..................... roughly 8-17 min

set -euo pipefail

# The web server reads the published pages as its own user, so they must be
# world-readable. Set here because the caller's umask is inherited: with 077 the
# build succeeds, the deploy finishes, and every page answers 403 (2026-12-30).
umask 022

APP_DIR=/srv/peptides
REPO_DIR="${APP_DIR}/repo"
ENV_FILE="${APP_DIR}/.env"
RELEASES_DIR="${APP_DIR}/releases"
CURRENT_LINK="${APP_DIR}/current"
WEB_ROOT="${APP_DIR}/storefront"
LOCK_FILE="${APP_DIR}/deploy.lock"
KEEP_RELEASES=5

log()  { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[warn] %s\033[0m\n' "$*"; }
die()  { printf '\n\033[1;31m[fail] %s\033[0m\n' "$*" >&2; exit 1; }

TARGET_SHA="${1:-}"
[[ -n "${TARGET_SHA}" ]] || die "Usage: deploy.sh <commit-sha>"
[[ -f "${ENV_FILE}" ]]   || die "Missing ${ENV_FILE} — run provision.sh first."
[[ "${EUID}" -eq 0 ]]    || die "Run as root (it manages systemd units and file ownership)."

# This script puts every value of the env file into its own environment and runs
# the code in a release, all as root. So both belong to root: the `medusa` user
# that the shop runs as can read them, but not change them.
for path in "${ENV_FILE}" "${RELEASES_DIR}"; do
	[[ -n "$(find "${path}" -maxdepth 0 -user root ! -perm /022)" ]] \
		|| die "${path} can be changed by someone other than root. Check what is in it, then
	     restore its owner and mode. See 'Layout on the server' in docs/deploy.md."
done

# ---------------------------------------------------------------------------
# Lock. Held for the whole run; a second deploy aborts rather than interleaving.
# ---------------------------------------------------------------------------
exec 9>"${LOCK_FILE}"
if ! flock -n 9; then
	die "Another deploy holds ${LOCK_FILE}. Wait for it to finish, then re-run.
     Do not intervene on the server while it runs."
fi
printf 'pid=%s sha=%s started=%s\n' "$$" "${TARGET_SHA}" "$(date -Is)" >&9

# Load a KEY=VALUE file without letting the shell touch the values.
#
# `source` is wrong for these files. The gate's bcrypt hash looks like
# $2a$14$..., and bash expands $2 as a positional parameter — empty here, and
# under `set -u` it aborts the script outright. `read` performs no expansion, so
# the value arrives exactly as written. These files are consumed by systemd's
# EnvironmentFile, which also does no expansion; this keeps the deploy script on
# the same contract instead of quietly requiring a different one.
load_env_file() {
	local file="$1" key value
	[[ -f "${file}" ]] || return 0
	while IFS='=' read -r key value; do
		[[ "${key}" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
		export "${key}=${value}"
	done < <(grep -vE '^[[:space:]]*(#|$)' "${file}")
}

load_env_file "${ENV_FILE}"

: "${DATABASE_URL:?DATABASE_URL must be set in ${ENV_FILE}}"

SITE_DOMAIN="$(grep -E '^SITE_DOMAIN=' "${APP_DIR}/caddy.env" 2>/dev/null | cut -d= -f2- || true)"
: "${SITE_DOMAIN:=peptideeinkaufen.de}"

# ---------------------------------------------------------------------------
log "Resolving ${TARGET_SHA}"
# ---------------------------------------------------------------------------
cd "${REPO_DIR}"
git fetch --quiet origin main --tags

FULL_SHA="$(git rev-parse --verify "${TARGET_SHA}^{commit}" 2>/dev/null)" \
	|| die "${TARGET_SHA} is not a commit in this repository."

# Refuse anything that is not on origin/main — no feature branches, no stashes,
# no local-only commits.
if ! git merge-base --is-ancestor "${FULL_SHA}" origin/main; then
	die "${FULL_SHA} is not an ancestor of origin/main.
     Deploy only commits that are merged to main and verified locally."
fi

git checkout --quiet --force "${FULL_SHA}"
echo "Deploying ${FULL_SHA} ($(git log -1 --format=%s "${FULL_SHA}"))"

RELEASE_DIR="${RELEASES_DIR}/${FULL_SHA}"
# After a catalog change the live commit is deployed again. The shop is running
# from this directory then, so build next to it instead of replacing it.
if [[ "$(readlink -f "${CURRENT_LINK}")" == "${RELEASE_DIR}" ]]; then
	RELEASE_DIR="${RELEASE_DIR}-rebuild"
fi

# ---------------------------------------------------------------------------
log "Building Medusa  (expect 4-9 min)"
# ---------------------------------------------------------------------------
cd "${REPO_DIR}/backend"
# --prefer-offline on both `npm ci`: serve from the local npm cache and go to
# the registry only for genuinely missing packages. registry.npmjs.org is
# behind Cloudflare, which rate-limits this box by request volume, and a deploy
# runs three installs back to back — the burst is what trips E429, not the
# total, which is why waiting between deploys never helped. This complements the
# maxsockets/retry settings provision.sh sets rather than replacing them.
# Not --offline: a new dependency is still fetched, so a lockfile change cannot
# silently install stale packages. See docs/deploy-speed.md.
npm ci --prefer-offline --no-audit --no-fund

# NODE_ENV must not be production for the build: medusa-config.ts refuses to
# load a production config without the runtime secrets, and `medusa build` loads
# the config to generate types.
NODE_ENV=development npx turbo run build --filter=@dtc/backend

BUILD_OUTPUT="${REPO_DIR}/backend/apps/backend/.medusa/server"
[[ -d "${BUILD_OUTPUT}" ]] || die "medusa build produced no ${BUILD_OUTPUT}"

# ---------------------------------------------------------------------------
log "Assembling release  (expect 1-3 min)"
# ---------------------------------------------------------------------------
rm -rf "${RELEASE_DIR}"
mkdir -p "${RELEASE_DIR}"
cp -a "${BUILD_OUTPUT}/." "${RELEASE_DIR}/"

# The build output is a self-contained app with its own package.json, but its
# lock file stays behind in the workspace. Without one npm takes the newest
# version every range allows, and the shop runs on packages nobody tested. So
# write the app's part of the workspace's lock file first.
cd "${RELEASE_DIR}"
node - "${REPO_DIR}/backend/package-lock.json" package-lock.json <<'EOF'
const { readFileSync, writeFileSync } = require("node:fs");
const [from, to] = process.argv.slice(2);
const { lockfileVersion, packages: all } = JSON.parse(readFileSync(from, "utf8"));
const packages = { "": all["apps/backend"] };
// The app's own copies come second, so they win over the shared ones.
for (const folder of ["", "apps/backend/"]) {
	for (const [path, entry] of Object.entries(all)) {
		if (path.startsWith(`${folder}node_modules/`) && !entry.link) {
			packages[path.slice(folder.length)] = entry;
		}
	}
}
writeFileSync(to, JSON.stringify({ lockfileVersion, requires: true, packages }));
EOF
# No --prefer-offline: npm only looks up the few packages the workspace resolves
# differently, and an old cached answer may not know their newest versions.
npm install --omit=dev --no-audit --no-fund

# ---------------------------------------------------------------------------
log "Running database migrations  (expect 5-30 s)"
# ---------------------------------------------------------------------------
# Against the new release, before it starts serving. Migrations are forward-only
# — see "Rollback" in docs/deploy.md before deploying across a schema change.
#
# The command asks before it changes or drops a link table, and here it would wait
# for the answer forever. So answer up front: "safe" leaves such a change out, and
# does not say so. Run it on a local copy first, where it asks; if the change is
# wanted, deploy with LINK_CHANGES=all.
(
	cd "${RELEASE_DIR}"
	export NODE_ENV=production
	answers=("--execute-${LINK_CHANGES:-safe}-links")
	# Newer Medusa versions ask about search indexes too. An older one refuses to
	# run with an option it does not know, so look first.
	help="$(npx medusa db:migrate --help 2>/dev/null || true)"
	if [[ "${help}" == *--execute-safe-search* ]]; then
		answers+=(--execute-safe-search)
	fi
	npx medusa db:migrate "${answers[@]}"
)

# ---------------------------------------------------------------------------
log "Switching to the new release"
# ---------------------------------------------------------------------------
PREVIOUS_SHA=""
if [[ -L "${CURRENT_LINK}" ]]; then
	PREVIOUS_SHA="$(basename "$(readlink -f "${CURRENT_LINK}")")"
fi

# ln -sfn onto a temp name then mv is atomic; `ln -sfn` directly on an existing
# symlink is not, and a request landing in the gap would find nothing.
ln -sfn "${RELEASE_DIR}" "${CURRENT_LINK}.tmp"
mv -Tf "${CURRENT_LINK}.tmp" "${CURRENT_LINK}"

# Reinstall the unit from the deployed commit. provision.sh also does this, but
# it runs once — without this a change to medusa.service would sit in the repo
# and never reach systemd, and the discrepancy only shows up as behaviour that
# does not match the file you are reading.
install -m 0644 "${REPO_DIR}/deploy/medusa.service" /etc/systemd/system/medusa.service
# The nightly backup, for the same reason. A rollback to a commit from before it
# existed keeps the installed one.
if [[ -f "${REPO_DIR}/deploy/backup.sh" ]]; then
	install -m 0755 "${REPO_DIR}/deploy/backup.sh" /usr/local/sbin/peptides-backup
	install -m 0644 "${REPO_DIR}"/deploy/peptides-backup*.{service,timer} /etc/systemd/system/
fi
systemctl daemon-reload

# Clear any failed state from a previous crash loop, or `restart` refuses once
# the start limit has been hit.
systemctl reset-failed medusa 2>/dev/null || true
systemctl restart medusa

# ---------------------------------------------------------------------------
log "Waiting for Medusa  (expect 20-60 s)"
# ---------------------------------------------------------------------------
healthy=0
for _ in $(seq 1 60); do
	if curl -fsS --max-time 3 http://127.0.0.1:9000/health >/dev/null 2>&1; then
		healthy=1
		break
	fi
	sleep 3
done

if [[ "${healthy}" -ne 1 ]]; then
	journalctl -u medusa -n 60 --no-pager || true
	if [[ -n "${PREVIOUS_SHA}" && -d "${RELEASES_DIR}/${PREVIOUS_SHA}" ]]; then
		warn "Rolling the symlink back to ${PREVIOUS_SHA} and restarting."
		ln -sfn "${RELEASES_DIR}/${PREVIOUS_SHA}" "${CURRENT_LINK}.tmp"
		mv -Tf "${CURRENT_LINK}.tmp" "${CURRENT_LINK}"
		systemctl restart medusa
		die "Medusa did not become healthy. Rolled back to ${PREVIOUS_SHA}.
     NOTE: migrations already ran and are NOT undone."
	fi
	die "Medusa did not become healthy within 3 minutes."
fi
echo "Medusa healthy."

# ---------------------------------------------------------------------------
log "Building the storefront  (expect 2-4 min)"
# ---------------------------------------------------------------------------
# The Astro build calls Medusa in getStaticPaths, so it runs only once the
# backend is up. astro.config.mjs reads ./.env via process.loadEnvFile, so the
# build values go into a file rather than the environment.
#
# PUBLIC_ORDERS_ENABLED is derived from ORDERS_ENABLED rather than being its own
# variable: medusa.service reads ORDERS_ENABLED from this same env file at
# runtime, and two variables for one question would eventually disagree — a
# checkout the API refuses, or worse, the reverse.
# See docs/specs/2026-07-30-orders-closed.md.
if [[ -z "${PUBLIC_MEDUSA_PUBLISHABLE_KEY:-}" ]]; then
	warn "PUBLIC_MEDUSA_PUBLISHABLE_KEY is empty — skipping the storefront build."
	warn "This is expected on the FIRST deploy. Create an admin user and a"
	warn "publishable key, put it in ${ENV_FILE}, then re-run this script."
	warn "See 'First deploy' in docs/deploy.md."
else
	cat >"${REPO_DIR}/storefront/.env" <<-EOF
		PUBLIC_SITE_URL=${PUBLIC_SITE_URL}
		PUBLIC_MEDUSA_BACKEND_URL=${PUBLIC_MEDUSA_BACKEND_URL}
		PUBLIC_MEDUSA_PUBLISHABLE_KEY=${PUBLIC_MEDUSA_PUBLISHABLE_KEY}
		PUBLIC_GA_MEASUREMENT_ID=${PUBLIC_GA_MEASUREMENT_ID:-}
		PUBLIC_GOOGLE_SITE_VERIFICATION=${PUBLIC_GOOGLE_SITE_VERIFICATION:-}
		INDEXNOW_KEY=${INDEXNOW_KEY:-}
		PUBLIC_ORDERS_ENABLED=${ORDERS_ENABLED:-}
		PUBLIC_ORDER_EMAIL_ENABLED=${ORDER_EMAIL_ENABLED:-}
	EOF
	chmod 600 "${REPO_DIR}/storefront/.env"

	cd "${REPO_DIR}/storefront"
	npm ci --prefer-offline --no-audit --no-fund
	npm run build

	[[ -f "${REPO_DIR}/storefront/dist/index.html" ]] \
		|| die "Storefront build produced no dist/index.html."

	# The build dates every page with its own time. Put in when each one really
	# changed; without that the site is still fine, so never stop here.
	node scripts/sitemap-dates.mjs --state "${APP_DIR}/sitemap-state.json" \
		|| warn "The sitemaps now claim that every page changed in this deploy."

	mkdir -p "${WEB_ROOT}"
	rsync -a --delete "${REPO_DIR}/storefront/dist/" "${WEB_ROOT}/"
	echo "Storefront published to ${WEB_ROOT}"
	STOREFRONT_BUILT=1
fi

# ---------------------------------------------------------------------------
log "Reloading Caddy"
# ---------------------------------------------------------------------------
# Validate the repo copy BEFORE installing it, or an invalid Caddyfile is
# already on disk when validation fails and the next restart takes the site
# down. The subshell loads caddy.env because the config is full of {$VAR}
# placeholders that only the caddy unit normally has in its environment —
# without them validation fails on a perfectly good file.
(
	load_env_file "${APP_DIR}/caddy.env"
	caddy validate --config "${REPO_DIR}/deploy/Caddyfile" --adapter caddyfile >/dev/null 2>&1
) || die "deploy/Caddyfile is invalid, or ${APP_DIR}/caddy.env is incomplete.
     Not installing it — the running config is untouched.
     Reproduce with: caddy validate --config ${REPO_DIR}/deploy/Caddyfile --adapter caddyfile"

install -m 0644 "${REPO_DIR}/deploy/Caddyfile" /etc/caddy/Caddyfile
systemctl reload-or-restart caddy

# ---------------------------------------------------------------------------
log "Pruning old releases (keeping ${KEEP_RELEASES})"
# ---------------------------------------------------------------------------
# shellcheck disable=SC2012
ls -1dt "${RELEASES_DIR}"/*/ 2>/dev/null | tail -n "+$((KEEP_RELEASES + 1))" | while read -r old; do
	[[ "$(readlink -f "${old}")" == "$(readlink -f "${CURRENT_LINK}")" ]] && continue
	echo "  removing $(basename "${old}")"
	rm -rf "${old}"
done

# ---------------------------------------------------------------------------
log "Verifying"
# ---------------------------------------------------------------------------
api_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 \
	"https://api.${SITE_DOMAIN}/health" || echo 000)"
site_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 \
	"https://${SITE_DOMAIN}/" || echo 000)"

# The admin dashboard is the same Medusa, so this is not a second health check —
# it is a check on the hostname. A brand new subdomain fails here first, either
# because the DNS record is missing or because Caddy has not issued its
# certificate yet, and both look like "the admin is down" from a browser.
admin_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 \
	"https://admin.${SITE_DOMAIN}/" || echo 000)"

# Fetch the BODY too, not just the status. A status alone proves little: a
# misconfigured error handler can return one status and serve entirely different
# content, which has shipped here before.
site_body="$(curl -s --max-time 10 "https://${SITE_DOMAIN}/" 2>/dev/null | head -c 4000 || true)"

echo "  https://api.${SITE_DOMAIN}/health  -> ${api_code}  (expect 200)"
echo "  https://${SITE_DOMAIN}/            -> ${site_code}  (expect 200, public since 2026-07-29)"
echo "  https://admin.${SITE_DOMAIN}/      -> ${admin_code}  (expect 302 to /app)"

[[ "${api_code}" == "200" ]] \
	|| warn "API health check did not return 200. Check: journalctl -u medusa -n 100"

if [[ "${admin_code}" == "000" ]]; then
	warn "admin.${SITE_DOMAIN} did not answer at all. Most likely the DNS A record"
	warn "is missing, or Caddy has not issued its certificate yet:"
	warn "  dig +short admin.${SITE_DOMAIN}"
	warn "  journalctl -u caddy -n 50 --no-pager"
elif [[ "${admin_code}" != "302" ]]; then
	warn "admin.${SITE_DOMAIN} returned ${admin_code}; expected a 302 to /app."
fi

# The site is public by decision. A 401 now means someone reinstated basic auth
# without meaning to — the inverse of the check this replaced.
if [[ "${site_code}" == "401" ]]; then
	warn "The storefront answered 401 — something is asking for credentials."
	warn "The pre-launch gate was removed on 2026-07-29; check deploy/Caddyfile."
elif [[ "${site_code}" != "200" ]]; then
	warn "Storefront returned ${site_code}; expected 200."
elif ! grep -qiE '<!doctype|<html' <<<"${site_body}"; then
	warn "Storefront returned 200 but the body is not HTML. Check the root path and"
	warn "the handle_errors block in deploy/Caddyfile."
fi

# The legal pages became indexable on 2026-08-15 by explicit decision, while
# they still carry [Platzhalter] data (docs/go-live-checklist.md §2). So the
# noindex check is gone and the draft banner is checked instead: that banner is
# now the only thing telling a visitor arriving from a search result that the
# text is not final, which makes losing it the silent failure worth catching.
if ! grep -q 'Noch nicht rechtsverbindlich' "${WEB_ROOT}/impressum/index.html" 2>/dev/null; then
	warn "/impressum no longer carries the draft banner. If its company data is"
	warn "still [Platzhalter], restore the draft prop — the page is indexable."
fi

# ---------------------------------------------------------------------------
log "Pinging IndexNow  (expect under 5 s)"
# ---------------------------------------------------------------------------
# Last, on purpose: the new files are published, Caddy has reloaded, and the URLs
# we are about to advertise already serve the new content. Pinging any earlier
# invites a crawl of the release being replaced.
#
# The script decides for itself whether to submit: it checks that
# https://<domain>/<key>.txt is publicly readable and that the built HTML actually
# changed, and skips cleanly otherwise. Never fatal — a search engine being
# unreachable is not a bad deploy. See docs/indexnow.md.
#
# Gated on STOREFRONT_BUILT rather than on dist/ existing: a deploy that skipped
# the storefront build leaves the PREVIOUS build in dist/, and diffing that would
# resubmit whatever it happens to contain.
if [[ -z "${INDEXNOW_KEY:-}" ]]; then
	echo "  INDEXNOW_KEY not set in ${ENV_FILE} — skipping (this is the off switch)."
elif [[ "${STOREFRONT_BUILT:-0}" != "1" ]]; then
	echo "  No storefront build in this deploy — skipping."
else
	(
		cd "${REPO_DIR}/storefront"
		node scripts/indexnow-submit.mjs --state "${APP_DIR}/indexnow-state.json"
	) || warn "IndexNow submission failed. The deploy itself is fine; the state file was
       not updated, so the next deploy retries these URLs."
fi

log "Deployed ${FULL_SHA}"
