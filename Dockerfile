FROM node:25-alpine
WORKDIR /app
# the app needs only node itself: drop npm, npx and corepack (and their CVEs)
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY server.js index.html ./
ENV PORT=8095
USER node
EXPOSE 8095
HEALTHCHECK CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8095/"]
CMD ["node", "server.js"]
