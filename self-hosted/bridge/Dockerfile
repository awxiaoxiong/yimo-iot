FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY . .
EXPOSE 8080
# 本地状态缓存挂卷：/app/state
CMD ["node", "src/index.js"]
