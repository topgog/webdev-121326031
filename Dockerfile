# The production image: only what the app needs to run, and no secrets.
# Every value comes in when the container starts (docker run -e ..., or the host's settings).
FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

# The dependencies come first, so a change in src/ does not reinstall them.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY migrations ./migrations

# The app writes nothing to disk, so it needs no more rights than this.
USER node

EXPOSE 3000

# Shallow check: is the process answering? (The deep one, /health/ready, asks the database.)
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"

CMD ["node", "src/index.js"]
