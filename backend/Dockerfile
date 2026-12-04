# Test/staging image. Dev dependencies are kept so `npx ts-node src/db/cli.ts migrate`
# can run inside the container (the .sql migrations live in src/, not dist/).
FROM node:20-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "dist/main"]
