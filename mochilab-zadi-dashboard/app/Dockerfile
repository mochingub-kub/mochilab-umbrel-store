FROM node:24.22.2-bookworm-slim

LABEL org.opencontainers.image.source="https://github.com/mochingub-kub/mochilab-umbrel-store"
ENV NODE_ENV=production
WORKDIR /app

COPY deploy-umbrel/package.json deploy-umbrel/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY deploy-umbrel ./deploy-umbrel
COPY phase1 ./phase1
COPY phase3 ./phase3
COPY phase4 ./phase4
COPY phase4b ./phase4b
COPY polish ./polish
COPY icons ./icons
COPY review-20261112/test-source/lib ./review-20261112/test-source/lib

USER 1000:1000
EXPOSE 8787
CMD ["node", "deploy-umbrel/start.mjs"]
