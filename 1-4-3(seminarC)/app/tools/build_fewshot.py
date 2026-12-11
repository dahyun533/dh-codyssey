"""5단계 few_shot_examples.jsonl → Apps Script 파일(퓨샷예시.gs)로 변환한다.

예시를 고치면 JSONL만 고치고 이 스크립트를 다시 돌린 뒤 Apps Script에 붙여 넣는다.
    python app/tools/build_fewshot.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "5단계_퓨샷-상업성" / "few_shot_examples.jsonl"
TARGET = ROOT / "app" / "apps-script" / "퓨샷예시.gs"

KEEP = ["id", "platform", "sub_format", "content_tags", "static_set", "rhetorical_skeleton", "style_rules", "avoid_rules"]

examples = []
for line in SOURCE.read_text(encoding="utf-8").splitlines():
    if not line.strip():
        continue
    record = json.loads(line)
    if record.get("split") != "example":
        continue
    item = {key: record.get(key) for key in KEEP}
    shot = record["few_shot_example"]
    item["brief"] = shot["structured_input_brief"]
    item["good"] = shot["good_output"]
    item["whyAntiFails"] = shot.get("why_anti_fails")
    examples.append(item)

body = json.dumps(examples, ensure_ascii=False, indent=1)
TARGET.write_text(
    "// 자동 생성 파일: 5단계_퓨샷-상업성/few_shot_examples.jsonl 에서 app/tools/build_fewshot.py 로 만든다. 직접 고치지 않는다.\n"
    "// 예시 속 가게, 금액, 시간은 모두 가상이다(synthetic_facts_are_fictional).\n"
    f"const FEW_SHOT_EXAMPLES = {body};\n",
    encoding="utf-8",
)
print(f"{len(examples)}개 예시 → {TARGET.relative_to(ROOT)}")
