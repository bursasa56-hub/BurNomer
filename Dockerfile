FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/mini-app/package.json apps/mini-app/
COPY apps/server/package.json apps/server/
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/mini-app/package.json apps/mini-app/
COPY apps/server/package.json apps/server/
RUN npm ci --omit=dev
COPY --from=build /app/packages/shared/src packages/shared/src
COPY --from=build /app/apps/server/src apps/server/src
COPY --from=build /app/apps/mini-app/dist apps/mini-app/dist
EXPOSE 3000
CMD ["node", "--import", "tsx", "apps/server/src/index.ts"]
