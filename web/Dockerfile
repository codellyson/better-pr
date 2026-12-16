FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
ENV NODE_ENV=production PORT=3333 HOST=0.0.0.0 DB_PATH=/data/weaver.db
EXPOSE 3333
RUN mkdir -p /data && chown node:node /data
VOLUME /data
USER node
CMD ["node", "src/server.js"]
