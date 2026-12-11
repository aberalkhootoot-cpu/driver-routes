FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production TZ=Africa/Cairo
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY public ./public
COPY scripts ./scripts
RUN mkdir -p data uploads
EXPOSE 3000
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.js"]
