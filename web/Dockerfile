FROM node:22-bookworm-slim
# Build from the repository root after `npm --prefix web run build:ui`:
# docker build -f web/Dockerfile .
WORKDIR /app/web
COPY web/package.json ./
COPY web/src ./src
COPY client/app/dist ../client/app/dist
ENV NODE_ENV=production PORT=3333 HOST=0.0.0.0 DB_PATH=/data/weaver.db
EXPOSE 3333
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
CMD ["node", "src/server.js"]
