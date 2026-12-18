# Build context: repository root.  docker build -f infra/redirect/Dockerfile .
# The build fails if the Caddyfile is not valid, so a broken config never replaces a running one.
FROM caddy:2.11.9-alpine
COPY infra/redirect/Caddyfile /etc/caddy/Caddyfile
RUN caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
