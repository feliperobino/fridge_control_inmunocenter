FROM node:20-alpine3.19 AS builder
RUN apk add --no-cache openssl
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY prisma ./prisma
COPY src ./src
COPY scripts ./scripts
COPY assets ./assets
RUN npx prisma generate

FROM node:20-alpine3.19
RUN apk add --no-cache openssl
WORKDIR /app

ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/src ./src
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/assets ./assets
COPY package*.json ./

EXPOSE 3000

CMD ["node", "src/server.js"]
