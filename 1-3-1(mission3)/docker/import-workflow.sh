#!/bin/sh
# 제출한 워크플로우 JSON을 처음 한 번만 가져온다.
# 다시 가져오면 화면에서 연결한 계정과 시트 선택이 지워지므로 표시 파일로 건너뛴다.
set -eu

SOURCE=/import/workflow.json
MARKER=/home/node/.n8n/.workflow-imported

if [ -f "$MARKER" ]; then
  echo "워크플로우를 이미 가져왔으므로 건너뜁니다."
  exit 0
fi

# CLI 가져오기에는 워크플로우 id가 필요하다. 원본은 두고 복사본에만 붙인다.
node -e '
const fs = require("fs");
const workflow = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
workflow.id = workflow.id || "robloxRecommend1";
fs.writeFileSync("/tmp/workflow.json", JSON.stringify(workflow));
' "$SOURCE"

n8n import:workflow --input=/tmp/workflow.json
touch "$MARKER"
