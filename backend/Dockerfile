FROM node:22-alpine AS build
WORKDIR /workspace
COPY package*.json ./
COPY app/package.json ./app/package.json
COPY backend/package.json ./backend/package.json
COPY automation/package.json ./automation/package.json
RUN npm ci --include=optional --workspace @auction-house/backend --include-workspace-root
COPY backend ./backend
RUN npm run build --workspace @auction-house/backend && npm test --workspace @auction-house/backend

FROM node:22-alpine
WORKDIR /workspace
ENV NODE_ENV=production
COPY --from=build /workspace/node_modules ./node_modules
COPY --from=build /workspace/backend/package.json ./backend/package.json
COPY --from=build /workspace/backend/dist ./backend/dist
WORKDIR /workspace/backend
EXPOSE 4000
CMD ["node", "dist/server.js"]
