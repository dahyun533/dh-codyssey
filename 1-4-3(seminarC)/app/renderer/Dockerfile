# 7단계 릴스 렌더러. Playwright 공식 이미지(Chromium 포함)에 FFmpeg, edge-tts, 한글 글꼴을 더한다.
FROM mcr.microsoft.com/playwright:v1.64.0-noble
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3-pip fonts-noto-cjk fonts-noto-color-emoji \
 && pip3 install --no-cache-dir --break-system-packages edge-tts \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.js instagram.js ./
COPY template ./template
ENV PORT=8090 SKILL_DIR=/skill OUT_DIR=/out
EXPOSE 8090
CMD ["node", "server.js"]
