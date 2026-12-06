FROM node:22-alpine
WORKDIR /app
COPY docker/server.js ./server.js
COPY studio(v.코랩 후).html ./page.html
ENV PAGE_PATH=/app/page.html PORT=8080
USER node
EXPOSE 8080
CMD ["node", "server.js"]
