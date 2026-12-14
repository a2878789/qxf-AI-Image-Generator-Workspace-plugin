#!/usr/bin/env python3
"""校验根目录 presets-library.json，并可选同步生成四端内置 presets.js。

用法：
  python scripts/sync-presets.py              # 仅校验 presets-library.json
  python scripts/sync-presets.py --to-js      # 校验并同步更新四端 presets.js（含更新时间戳）
  python scripts/sync-presets.py --touch      # 校验并刷新 presets-library.json 的 updatedAt
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIBRARY_FILE = ROOT / "presets-library.json"
PLUGIN_DIRS = ("wps-ppt", "wps-word", "photoshop", "illustrator")
VALID_CAPTURE_MODES = {"none", "full", "selection"}


def validate_library(data: dict) -> tuple[list[str], list[dict], dict[str, list[dict]]]:
    if not isinstance(data, dict):
        sys.exit("错误：presets-library.json 根节点必须是 JSON 对象")

    raw_skills = data.get("skills")
    if not isinstance(raw_skills, list) or not raw_skills:
        sys.exit("错误：skills 必须是非空数组")

    seen_skill_ids: set[str] = set()
    skills: list[dict] = []
    skill_cats: list[str] = ["全部"]
    raw_cats = data.get("skillCategories")
    if isinstance(raw_cats, list):
        for c in raw_cats:
            if isinstance(c, str) and c.strip() and c.strip() not in skill_cats:
                skill_cats.append(c.strip())

    for idx, item in enumerate(raw_skills):
        if not isinstance(item, dict):
            sys.exit(f"错误：skills[{idx}] 不是对象")
        sid = str(item.get("id") or "").strip()
        name = str(item.get("name") or "").strip()
        sys_prompt = str(item.get("systemPrompt") or "").strip()
        if not sid:
            sys.exit(f"错误：skills[{idx}] 缺少 id")
        if sid in seen_skill_ids:
            sys.exit(f"错误：skills 存在重复 id: {sid}")
        seen_skill_ids.add(sid)
        if not name or not sys_prompt:
            sys.exit(f"错误：技能 {sid} 缺少 name 或 systemPrompt")
        cat = str(item.get("category") or "其他").strip() or "其他"
        if cat not in skill_cats:
            skill_cats.append(cat)
        capture_mode = str(item.get("captureMode") or "full").strip()
        if capture_mode not in VALID_CAPTURE_MODES:
            sys.exit(f"错误：技能 {sid} 的 captureMode 无效: {capture_mode}（仅允许 none / full / selection）")
        skills.append({
            "id": sid,
            "category": cat,
            "name": name,
            "desc": str(item.get("desc") or "").strip() or sys_prompt[:36],
            "captureMode": capture_mode,
            "systemPrompt": sys_prompt,
            "userTemplate": str(item.get("userTemplate") or "").strip(),
            "hideAnnotationAfter": bool(item.get("hideAnnotationAfter", False)),
            "featherMask": bool(item.get("featherMask", False)),
        })

    raw_prompts = data.get("prompts")
    if not isinstance(raw_prompts, dict):
        sys.exit("错误：prompts 必须是分类对象")

    seen_prompt_ids: set[str] = set()
    prompts: dict[str, list[dict]] = {}
    for cat, items in raw_prompts.items():
        if cat == "我的收藏":
            continue
        cat_name = str(cat).strip()
        if not cat_name:
            continue
        if not isinstance(items, list):
            sys.exit(f"错误：prompts[{cat_name}] 必须是数组")
        cleaned_list: list[dict] = []
        for idx, item in enumerate(items):
            if not isinstance(item, dict):
                sys.exit(f"错误：prompts[{cat_name}][{idx}] 不是对象")
            pid = str(item.get("id") or "").strip()
            label = str(item.get("label") or "").strip()
            text = str(item.get("text") or "").strip()
            if not pid:
                sys.exit(f"错误：prompts[{cat_name}][{idx}] 缺少 id")
            if pid in seen_prompt_ids:
                sys.exit(f"错误：prompts 存在重复 id: {pid}")
            seen_prompt_ids.add(pid)
            if not label or not text:
                sys.exit(f"错误：提示词 {pid} 缺少 label 或 text")
            cleaned_list.append({"id": pid, "label": label, "text": text})
        prompts[cat_name] = cleaned_list

    return skill_cats, skills, prompts


def build_presets_js(skill_cats: list[str], skills: list[dict], prompts: dict[str, list[dict]]) -> str:
    prompts_with_fav = dict(prompts)
    prompts_with_fav["我的收藏"] = []
    total_prompts = sum(len(v) for v in prompts.values())
    payload = {
        "SKILL_CATEGORIES": skill_cats,
        "DEFAULT_SKILLS": skills,
        "DEFAULT_PROMPTS": prompts_with_fav,
    }
    body = json.dumps(payload, ensure_ascii=False, indent=2)
    return (
        f"// 内置 {len(skills)} 个专业设计 Skills 工作流 + {total_prompts} 个分类提示词库\n"
        f"// 此文件可由 scripts/sync-presets.py --to-js 从根目录 presets-library.json 自动生成\n"
        f"window.AI_PRESETS = {body};\n"
    )


def main() -> None:
    ap = argparse.ArgumentParser(description="校验 presets-library.json 并可选同步到四端 presets.js")
    ap.add_argument("--to-js", action="store_true", help="同步写入四端 presets.js（保持四端字节一致）")
    ap.add_argument("--touch", action="store_true", help="刷新 presets-library.json 的 updatedAt 字段")
    args = ap.parse_args()

    if not LIBRARY_FILE.is_file():
        sys.exit(f"找不到 {LIBRARY_FILE}")

    raw = json.loads(LIBRARY_FILE.read_text(encoding="utf-8"))
    skill_cats, skills, prompts = validate_library(raw)
    total_prompts = sum(len(v) for v in prompts.values())
    print(f"校验通过：{len(skills)} 个技能（{len(skill_cats) - 1} 个分类），{total_prompts} 条提示词（{len(prompts)} 个分类）")

    if args.touch or args.to_js:
        raw["schemaVersion"] = int(raw.get("schemaVersion") or 1)
        raw["updatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
        raw["skillCategories"] = skill_cats
        raw["skills"] = skills
        raw["prompts"] = prompts
        LIBRARY_FILE.write_text(json.dumps(raw, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"已更新 {LIBRARY_FILE.name} (updatedAt={raw['updatedAt']})")

    if args.to_js:
        js_text = build_presets_js(skill_cats, skills, prompts)
        for d in PLUGIN_DIRS:
            target = ROOT / d / "presets.js"
            with target.open("w", encoding="utf-8", newline="\n") as f:
                f.write(js_text)
            print(f"  已同步 {target.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
