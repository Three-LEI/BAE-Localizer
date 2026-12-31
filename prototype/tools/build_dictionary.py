#!/usr/bin/env python3
"""Build the identity-keyed bilingual dictionary shipped with the panel.

Inputs (read-only):
  * BAE's plugin cache, which supplies stable match names, parameter IDs and
    canonical English definition names;
  * the translation corpus from the user's earlier Sapphire/BCC localization
    project (`Replace_Map.json` and `ZyName.json`).

The output stores each translation under an effect identity / parameter ID,
never as a global raw-text replacement. The Chinese/English fields are
independent so the panel can switch either direction even when BAE itself is
running in Chinese.
"""

from __future__ import annotations

import argparse
import collections
import json
import os
import pathlib
import sys


DEFAULT_CACHE = (
    pathlib.Path(os.environ.get("LOCALAPPDATA", pathlib.Path.home() / "AppData/Local"))
    / "BAE"
    / "Cache"
    / "aex-plugins.json"
)
DEFAULT_REFERENCE = pathlib.Path(__file__).resolve().parents[1] / "dictionary-sources"

DEFAULT_OUTPUT = pathlib.Path(__file__).resolve().parents[1] / "cep-panel" / "dictionary" / "builtin.json"
CONTROLS_OUTPUT = DEFAULT_OUTPUT.with_name("builtin-controls.json")
DEFAULT_CATALOG = (
    pathlib.Path(__file__).resolve().parents[2]
    / "BetterEffects-v0.2.7"
    / "crates"
    / "bae-catalog"
    / "src"
    / "effects.tsv"
)

# Punctuation that naturally appears in Chinese plugin parameter labels.
EXTRA_PUNCTUATION = set("，。！？、；：（）【】《》“”‘’—…·×°％＋－／→←↑↓±≤≥≠∞")


def has_cjk(text: str) -> bool:
    return any(0x3400 <= ord(char) <= 0x9FFF for char in text)


def clean_label(text: str) -> bool:
    """Reject mojibake and control characters; keep normal CJK/ASCII labels."""
    if not text or text != text.strip():
        return False
    for char in text:
        code = ord(char)
        if code < 32 or code == 127:
            return False
        if code < 128:
            continue
        if 0x3400 <= code <= 0x4DBF or 0x4E00 <= code <= 0x9FFF:
            continue
        if 0xFF00 <= code <= 0xFFEF or char in EXTRA_PUNCTUATION:
            continue
        return False
    return True


def load_json(path: pathlib.Path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def unique_effects(cache: dict) -> dict[str, dict]:
    effects: dict[str, dict] = {}
    for file_entry in cache.get("files", {}).values():
        for wrapped in file_entry.get("effects", []):
            if not isinstance(wrapped, dict) or "Ok" not in wrapped:
                continue
            effect = wrapped["Ok"]
            match_name = effect.get("match_name")
            if match_name and match_name not in effects:
                effects[match_name] = effect
    return effects


def normalized_category_key(value: str) -> str:
    text = str(value or "").strip().lower()
    text = text.replace("&&", "&").replace(" and ", " & ")
    text = " ".join(text.replace("&", " & ").split())
    return text


def builtin_categories(path: pathlib.Path) -> set[str]:
    """Categories BAE already translates for its own AE effect directory."""
    result: set[str] = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        columns = line.split("\t")
        if len(columns) >= 2:
            result.add(columns[0])
    return result


def build(args: argparse.Namespace) -> dict:
    cache = load_json(args.cache)
    reference = args.reference
    replace_map = load_json(reference / "Replace_Map.json")
    name_map = load_json(reference / "ZyName.json")
    reverse_map: dict[str, list[str]] = collections.defaultdict(list)
    for english, chinese in replace_map.items():
        reverse_map[chinese].append(english)

    effects = unique_effects(cache)
    effect_entries: list[dict] = []
    for match_name, effect in sorted(effects.items()):
        source = str(effect.get("name") or "").strip()
        if not clean_label(source):
            continue
        entry = {"match_name": match_name, "source": effect.get("name") or source, "en": source}
        chinese = name_map.get(match_name) or name_map.get(effect.get("name")) or name_map.get(source)
        if isinstance(chinese, str) and clean_label(chinese):
            entry["zh"] = chinese
        effect_entries.append(entry)

    parameter_entries: list[dict] = []
    stats = collections.Counter()
    for match_name, effect in sorted(effects.items()):
        is_sapphire = match_name.startswith("S_")
        is_bcc = "BCC" in match_name.upper()
        if not (is_sapphire or is_bcc):
            continue
        seen_ids: set[int] = set()
        for parameter in effect.get("params", []):
            name = parameter.get("name") or ""
            kind = next(iter(parameter.get("kind") or {}), "")
            if not name or kind in ("GroupEnd", "NoData") or not clean_label(name):
                stats["skipped_unclean_or_empty"] += 1
                continue
            param_id = parameter.get("disk_id")
            if not isinstance(param_id, int) or param_id < 0 or param_id > 0xFFFFFFFF:
                stats["skipped_invalid_id"] += 1
                continue
            if param_id in seen_ids:
                stats["skipped_duplicate_id"] += 1
                continue
            seen_ids.add(param_id)

            english = chinese = None
            if has_cjk(name):
                chinese = name
                candidates = reverse_map.get(name, [])
                if len(candidates) == 1 and clean_label(candidates[0]):
                    english = candidates[0]
                elif len(candidates) > 1:
                    stats["bcc_english_ambiguous_labels"] += 1
                else:
                    stats["bcc_english_missing_labels"] += 1
            else:
                english = name
                translated = replace_map.get(name)
                if isinstance(translated, str) and clean_label(translated):
                    chinese = translated

            if is_bcc and has_cjk(name) and english is None:
                # No trustworthy English original: omit the entry entirely so
                # English mode falls back to BAE's raw label instead of
                # guessing an ambiguous reverse translation.
                stats["bcc_english_omitted_params"] += 1
                continue

            entry = {
                "match_name": match_name,
                "param_id": param_id,
                "role": "label",
                "source": name,
            }
            if chinese:
                entry["zh"] = chinese
            if english:
                entry["en"] = english
            parameter_entries.append(entry)
            stats["sapphire_params" if is_sapphire else "bcc_params"] += 1
            stats["params_with_zh" if chinese else "params_without_zh"] += 1
            stats["params_with_en" if english else "params_without_en"] += 1

    effect_zh = sum("zh" in entry for entry in effect_entries)
    effect_en = sum("en" in entry for entry in effect_entries)
    parameter_zh = sum("zh" in entry for entry in parameter_entries)
    parameter_en = sum("en" in entry for entry in parameter_entries)
    # The name dictionary has two branches: effect names (keyed by match_name,
    # above) and plug-in group/category names (keyed by their exact source
    # string). BAE already translates its own AE directory categories, so only
    # plug-in-exclusive categories belong here. Internal AEX keys (starting
    # with `$$$`) are not user-facing names.
    builtin = builtin_categories(args.catalog)
    category_counts = collections.Counter(
        str(effect.get("category") or "") for effect in effects.values()
    )
    category_entries: list[dict] = []
    category_zh = 0
    for category in sorted(category_counts):
        if not category or category.startswith("$$$") or category in builtin:
            continue
        chinese = name_map.get(category)
        entry = {"source": category, "en": category}
        if isinstance(chinese, str) and clean_label(chinese):
            entry["zh"] = chinese
            category_zh += 1
        category_entries.append(entry)
    # Include every usable entry from the online name map. Entries that only
    # alias an existing category spelling (for example "BCC Color and Tone" /
    # "BCC Color & Tone") become category aliases; the remaining names become
    # identity-keyed effect names so an online download can update them.
    category_sources = {entry["source"] for entry in category_entries}
    alias_by_normalized = {
        normalized_category_key(source): source for source in category_sources
    }
    # Only an exact match_name collision is covered by the cache-derived
    # effect list. Display-name aliases from the online map are kept as their
    # own entries; this preserves every translation in ZyName.json and avoids
    # overriding a canonical effect with an obsolete display-name variant.
    covered_effect_names: set[str] = {
        entry["match_name"] for entry in effect_entries if isinstance(entry.get("match_name"), str)
    }
    category_aliases_added = 0
    for raw_key, raw_chinese in name_map.items():
        key = raw_key.strip() if isinstance(raw_key, str) else ""
        chinese = raw_chinese.strip() if isinstance(raw_chinese, str) else ""
        if not key or not chinese or key in category_sources:
            continue
        normalized = normalized_category_key(key)
        if normalized in alias_by_normalized:
            category_entries.append({"source": key, "en": key, "zh": chinese})
            category_sources.add(key)
            category_zh += 1
            category_aliases_added += 1
    online_effect_names_added = 0
    for raw_key, raw_chinese in name_map.items():
        key = raw_key.strip() if isinstance(raw_key, str) else ""
        chinese = raw_chinese.strip() if isinstance(raw_chinese, str) else ""
        if not key or not chinese or key in category_sources or key in covered_effect_names:
            continue
        effect_entries.append({"match_name": key, "source": key, "en": key, "zh": chinese})
        covered_effect_names.add(key)
        online_effect_names_added += 1
    effect_zh = sum("zh" in entry for entry in effect_entries)
    effect_en = sum("en" in entry for entry in effect_entries)
    category_en = len(category_entries)
    document = {
        "schema_version": 2,
        "locale": "bilingual",
        "name": "BAE插件汉化 · Sapphire / BCC 内置词典",
        "stats": {
            "effects_total": len(effect_entries),
            "effects_zh": effect_zh,
            "effects_en": effect_en,
            "parameters_total": len(parameter_entries),
            "parameters_zh": parameter_zh,
            "parameters_en": parameter_en,
            "categories_total": category_en,
            "categories_zh": category_zh,
            "categories_en": category_en,
            "online_effect_names_added": online_effect_names_added,
            "online_category_aliases_added": category_aliases_added,
        },
        "effects": effect_entries,
        "categories": category_entries,
        "parameters": parameter_entries,
    }

    print("effects:", len(effect_entries), "zh:", effect_zh, "en:", effect_en)
    print("categories:", len(category_entries), "zh:", category_zh, "en:", category_en)
    print("parameters:", len(parameter_entries), "zh:", parameter_zh, "en:", parameter_en)
    print("parameter families:", dict(collections.Counter(
        "Sapphire" if entry["match_name"].startswith("S_") else "BCC" for entry in parameter_entries
    )))
    for key, value in sorted(stats.items()):
        print(f"  {key}: {value}")
    s_glow = [entry for entry in parameter_entries if entry["match_name"] == "S_Glow"]
    print("S_Glow visible parameters represented:", len(s_glow))
    return document


def build_parameter_layers(
    label_entries: list[dict],
    control_entries: list[dict],
) -> tuple[list[dict], list[dict]]:
    """Collapse identity-keyed observations into the public vocabulary and
    plug-in-specific exceptions.

    A public parameter is a raw source string with one common translation.
    When a plug-in uses a different translation for the same source, that
    observation is emitted in ``ambiguous_parameters`` keyed by the effect's
    ``match_name``. The current Sapphire/BCC corpus is consistent across all
    plug-ins, so the built-in exception list is expected to be empty; the
    derivation still keeps future plugin updates correct instead of picking
    one meaning silently.
    """
    groups: dict[str, list[dict]] = collections.defaultdict(list)
    for entry in [*label_entries, *control_entries]:
        source = entry.get("source")
        if isinstance(source, str) and source:
            groups[source].append(entry)

    public: list[dict] = []
    exception_observations: dict[tuple[str, str], list[dict]] = collections.defaultdict(list)
    conflicts = 0
    for source in sorted(groups):
        observations = groups[source]
        zh_counts = collections.Counter(
            entry["zh"] for entry in observations if isinstance(entry.get("zh"), str) and entry["zh"]
        )
        en_counts = collections.Counter(
            entry["en"] for entry in observations if isinstance(entry.get("en"), str) and entry["en"]
        )
        zh = zh_counts.most_common(1)[0][0] if zh_counts else None
        en = en_counts.most_common(1)[0][0] if en_counts else None
        public_entry: dict = {
            "source": source,
            "occurrences": len(observations),
            "plugins": len({entry.get("match_name") for entry in observations if entry.get("match_name")}),
        }
        if zh is not None:
            public_entry["zh"] = zh
        if en is not None:
            public_entry["en"] = en
        public.append(public_entry)

        for entry in observations:
            has_zh = isinstance(entry.get("zh"), str) and bool(entry["zh"])
            has_en = isinstance(entry.get("en"), str) and bool(entry["en"])
            differs = (has_zh and entry["zh"] != zh) or (has_en and entry["en"] != en)
            if differs and entry.get("match_name"):
                exception_observations[(entry["match_name"], source)].append(entry)
                conflicts += 1

    ambiguous: list[dict] = []
    for (plugin, source), observations in sorted(exception_observations.items()):
        zh_counts = collections.Counter(
            entry["zh"] for entry in observations if isinstance(entry.get("zh"), str) and entry["zh"]
        )
        en_counts = collections.Counter(
            entry["en"] for entry in observations if isinstance(entry.get("en"), str) and entry["en"]
        )
        item: dict = {"plugin": plugin, "source": source}
        if zh_counts:
            item["zh"] = zh_counts.most_common(1)[0][0]
        if en_counts:
            item["en"] = en_counts.most_common(1)[0][0]
        ambiguous.append(item)

    print(
        "parameter layers:",
        f"public={len(public)}",
        f"plugins={len({entry.get('match_name') for entry in [*label_entries, *control_entries] if entry.get('match_name')})}",
        f"builtin ambiguities={len(ambiguous)}",
        f"conflicting observations={conflicts}",
    )
    return public, ambiguous


def merge_online_public_parameters(
    public_parameters: list[dict],
    replace_map: dict[str, str],
) -> list[dict]:
    """Make the full online Replace_Map the public parameter vocabulary.

    The cache-derived layer contributes occurrence counts and English
    fallbacks. Cache-only legacy labels (Chinese-host self translations,
    numeric suffix variants and untranslated observations) are deliberately
    not copied into the public table. Their identity-rich translations stay
    in ``parameter_identities`` and the context control layer for runtime
    fallback. Identity values from the online map ("RGB": "RGB") are not
    useful translations and are skipped.
    """
    existing = {
        entry["source"]: entry
        for entry in public_parameters
        if isinstance(entry.get("source"), str) and entry["source"]
    }
    merged: list[dict] = []
    covered: set[str] = set()
    for raw_source, raw_chinese in replace_map.items():
        source = raw_source.strip() if isinstance(raw_source, str) else ""
        chinese = raw_chinese.strip() if isinstance(raw_chinese, str) else ""
        if not source or not chinese or source == chinese or source in covered:
            continue
        prior = existing.get(source, {})
        merged.append({
            "source": source,
            "occurrences": int(prior.get("occurrences") or 0),
            "plugins": int(prior.get("plugins") or 0),
            "zh": chinese,
            "en": prior.get("en") or source,
        })
        covered.add(source)
    merged.sort(key=lambda entry: entry["source"])
    return merged


def translate_control_text(
    raw: str,
    replace_map: dict[str, str],
    reverse_map: dict[str, list[str]],
) -> tuple[str | None, str | None]:
    """Return (zh, en) for one control string observed in the plug-in cache.

    Controls are ordinary UI strings. Only strings that need a Chinese
    translation are emitted now: English names covered by the existing
    Sapphire/BCC phrase map. Chinese names already render correctly in the
    Chinese host and are added to future bilingual coverage when the host
    language switch is revisited.
    """
    if has_cjk(raw):
        return None, None
    translated = replace_map.get(raw)
    if not isinstance(translated, str) or not clean_label(translated) or translated == raw:
        return None, None
    return translated, raw


def build_controls(
    args: argparse.Namespace,
    effects: dict[str, dict],
) -> dict:
    """Build context-keyed translations for popup choices and button captions.

    Keys deliberately mirror parameter labels and remain scoped by effect
    identity plus parameter id. A popup item also includes its one-based menu
    index, so the same word can mean different things in two controls (or even
    twice in one menu). Button captions are separate from row labels, so a
    plug-in may use different wording for the row and the button itself.
    """
    reference = args.reference
    replace_map = load_json(reference / "Replace_Map.json")
    reverse_map: dict[str, list[str]] = collections.defaultdict(list)
    for english, chinese in replace_map.items():
        reverse_map[chinese].append(english)

    control_entries: list[dict] = []
    stats = collections.Counter()
    seen: set[tuple] = set()
    for match_name, effect in sorted(effects.items()):
        is_sapphire = match_name.startswith("S_")
        is_bcc = "BCC" in match_name.upper()
        if not (is_sapphire or is_bcc):
            continue
        for parameter in effect.get("params", []):
            kind = parameter.get("kind") or {}
            if not isinstance(kind, dict) or not kind:
                continue
            kind_name = next(iter(kind))
            payload = kind[kind_name]
            if not isinstance(payload, dict):
                continue
            param_id = parameter.get("disk_id")
            if not isinstance(param_id, int) or param_id < 0 or param_id > 0xFFFFFFFF:
                continue
            if kind_name == "Button":
                # A translated button may need a synthetic ParamUi entry when
                # the plug-in has not supplied one for this instance. The UI
                # entry carries `hidden` and `disabled`; synthesizing one with
                # defaults would unhide a hidden button or enable a disabled
                # one. Skip those definitions here so a caption lookup can
                # never broaden a control's visibility.
                ui = parameter.get("ui") or {}
                flags = parameter.get("flags") or {}
                if (isinstance(ui, dict) and ui.get("invisible")) or (
                    isinstance(flags, dict) and flags.get("hidden")
                ):
                    stats["button_hidden"] += 1
                    continue
                if (isinstance(ui, dict) and ui.get("disabled")) or (
                    isinstance(flags, dict) and flags.get("disabled")
                ):
                    stats["button_disabled"] += 1
                    continue
                raw = payload.get("label") or ""
                if not isinstance(raw, str) or not raw.strip():
                    continue
                zh, en = translate_control_text(raw, replace_map, reverse_map)
                if not zh:
                    stats["button_missing_zh"] += 1
                    continue
                key = (match_name, param_id, "button_caption", None, raw)
                if key in seen:
                    stats["button_duplicate"] += 1
                    continue
                seen.add(key)
                control_entries.append({
                    "match_name": match_name,
                    "param_id": param_id,
                    "role": "button_caption",
                    "source": raw,
                    "zh": zh,
                    "en": en,
                })
                stats["button_caption"] += 1
            elif kind_name == "Popup":
                choices = payload.get("choices") or []
                if not isinstance(choices, list):
                    continue
                for index, choice in enumerate(choices, 1):
                    item = choice.get("Item") if isinstance(choice, dict) else None
                    if not isinstance(item, str) or not item.strip():
                        continue
                    zh, en = translate_control_text(item, replace_map, reverse_map)
                    if not zh:
                        stats["choice_missing_zh"] += 1
                        continue
                    key = (match_name, param_id, "choice", index, item)
                    if key in seen:
                        stats["choice_duplicate"] += 1
                        continue
                    seen.add(key)
                    control_entries.append({
                        "match_name": match_name,
                        "param_id": param_id,
                        "role": "choice",
                        "choice": index,
                        "source": item,
                        "zh": zh,
                        "en": en,
                    })
                    stats["choice"] += 1

    control_entries.sort(key=lambda entry: (
        entry["match_name"],
        entry["param_id"],
        entry["role"],
        entry.get("choice") or 0,
        entry["source"],
    ))
    document = {
        "schema_version": 3,
        "locale": "bilingual",
        "name": "BAE插件汉化 · 上下文控件词典",
        "stats": {
            "controls_total": len(control_entries),
            "button_captions": stats["button_caption"],
            "choices": stats["choice"],
        },
        "parameter_identities": control_entries,
    }
    print("controls:", len(control_entries), "button_caption:", stats["button_caption"], "choice:", stats["choice"])
    print("  context stats:", {key: value for key, value in sorted(stats.items()) if key not in ("button_caption", "choice")})
    print("  (identity/context records used by the runtime; common vocabulary is in builtin.json)")
    return document


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=pathlib.Path, default=DEFAULT_CACHE)
    parser.add_argument("--reference", type=pathlib.Path, default=DEFAULT_REFERENCE)
    parser.add_argument("--catalog", type=pathlib.Path, default=DEFAULT_CATALOG)
    parser.add_argument("--output", type=pathlib.Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--controls-output", type=pathlib.Path, default=CONTROLS_OUTPUT)
    parser.add_argument("--pretty", action="store_true")
    args = parser.parse_args()
    legacy_labels = build(args)
    controls = build_controls(args, unique_effects(load_json(args.cache)))
    public_parameters, ambiguous_parameters = build_parameter_layers(
        legacy_labels.get("parameters", []),
        controls.get("parameter_identities", []),
    )
    public_parameters = merge_online_public_parameters(
        public_parameters,
        load_json(args.reference / "Replace_Map.json"),
    )
    legacy_identities = legacy_labels.pop("parameters", [])
    stats = dict(legacy_labels.get("stats", {}))
    stats.update({
        "parameters_total": len(public_parameters),
        "parameters_zh": sum(1 for entry in public_parameters if entry.get("zh")),
        "parameters_en": sum(1 for entry in public_parameters if entry.get("en")),
        "parameter_identities_total": len(legacy_identities),
        "ambiguous_parameters_total": len(ambiguous_parameters),
        "ambiguous_parameters_zh": sum(1 for entry in ambiguous_parameters if entry.get("zh")),
        "ambiguous_parameters_en": sum(1 for entry in ambiguous_parameters if entry.get("en")),
    })
    document = {
        "schema_version": 3,
        "locale": "bilingual",
        "name": "BAE插件汉化 · 公共与歧义参数字典",
        "stats": stats,
        "effects": legacy_labels.get("effects", []),
        "categories": legacy_labels.get("categories", []),
        "parameters": public_parameters,
        "ambiguous_parameters": ambiguous_parameters,
        "parameter_identities": legacy_identities,
    }
    # The editor uses only the lookup layers. Keep legacy identities in the
    # full file for the Hook, but do not make every editor open parse 4.5 MB of
    # runtime-only fallback data that the UI never reads.
    editor_document = {
        "schema_version": 3,
        "effects": document["effects"],
        "categories": document["categories"],
        "parameters": document["parameters"],
        "ambiguous_parameters": document["ambiguous_parameters"],
        "control_identities": len(controls.get("parameter_identities", [])),
    }
    print(
        "public parameters:",
        len(public_parameters),
        "zh:",
        stats["parameters_zh"],
        "en:",
        stats["parameters_en"],
        "from identities:",
        len(legacy_identities),
        "and controls:",
        len(controls.get("parameter_identities", [])),
        "ambig:",
        len(ambiguous_parameters),
    )
    if args.pretty:
        text = json.dumps(document, ensure_ascii=False, indent=2) + "\n"
    else:
        text = json.dumps(document, ensure_ascii=False, separators=(",", ":")) + "\n"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(text, encoding="utf-8")
    print(f"wrote {args.output} ({args.output.stat().st_size} bytes)")
    editor_output = args.output.with_name("builtin-editor.json")
    editor_text = json.dumps(editor_document, ensure_ascii=False, separators=(",", ":")) + "\n"
    editor_output.write_text(editor_text, encoding="utf-8")
    print(f"wrote {editor_output} ({editor_output.stat().st_size} bytes)")
    if args.pretty:
        control_text = json.dumps(controls, ensure_ascii=False, indent=2) + "\n"
    else:
        control_text = json.dumps(controls, ensure_ascii=False, separators=(",", ":")) + "\n"
    args.controls_output.parent.mkdir(parents=True, exist_ok=True)
    args.controls_output.write_text(control_text, encoding="utf-8")
    print(f"wrote {args.controls_output} ({args.controls_output.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
