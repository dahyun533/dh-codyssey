# 웹 화면(studio.html)과 Apps Script 중계 서버. API 키는 넣지 않는다.
FROM node:22-alpine
WORKDIR /app
COPY server.js ./server.js
COPY studio.html ./studio.html
ENV PAGE_PATH=/app/studio.html PORT=8080
USER node
EXPOSE 8080
CMD ["node", "server.js"]
