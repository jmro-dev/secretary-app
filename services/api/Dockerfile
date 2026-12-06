FROM node:22-alpine

RUN npm install -g pnpm@11.0.8

WORKDIR /repo

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/
COPY services/api/package.json ./services/api/

RUN pnpm install --frozen-lockfile --filter @secretary/api...

COPY services/api ./services/api

WORKDIR /repo/services/api

EXPOSE 5000

CMD ["node", "app.js"]
