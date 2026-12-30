//! Runtime discovery of BAE's label functions.
//!
//! A built-in signature never names a version or an RVA. Each entry starts
//! with a fixed opcode anchor and leaves every modrm/displacement byte
//! variable. Candidates are searched only in executable PE sections and must
//! be a real x64 unwind-table function start. A candidate is used only when it
//! is unique, otherwise the capability stays disabled and the CEP interface
//! continues to work normally.

pub const CAP_EFFECT_NAME: u32 = 1;
pub const CAP_PARAM_LABEL: u32 = 2;
pub const CAP_POPUP_OPTIONS: u32 = 4;
pub const CAP_BUTTON_CAPTIONS: u32 = 8;
pub const CAP_BROWSER_NAMES: u32 = 16;
pub const CAP_TIMELINE_REFRESH: u32 = 32;

pub const RESOLVE_IMAGE_ERROR: u32 = 1;
pub const RESOLVE_EFFECT_MISSING: u32 = 2;
pub const RESOLVE_PARAM_MISSING: u32 = 4;
pub const RESOLVE_POPUP_MISSING: u32 = 8;
pub const RESOLVE_REGISTERED_MISSING: u32 = 16;
pub const RESOLVE_INSTANCE_CONTROLS_MISSING: u32 = 32;
pub const RESOLVE_BROWSER_UI_MISSING: u32 = 64;
pub const RESOLVE_BROWSER_ROWS_MISSING: u32 = 128;
pub const RESOLVE_UI_TR_MISSING: u32 = 256;
pub const RESOLVE_TIMELINE_UI_MISSING: u32 = 512;
pub const RESOLVE_TIMELINE_TOGGLE_MISSING: u32 = 1024;
pub const RESOLVE_BROWSER_LISTED_MISSING: u32 = 2048;

const IMAGE_SCN_MEM_EXECUTE: u32 = 0x2000_0000;
const IMAGE_FILE_MACHINE_AMD64: u16 = 0x8664;
const PE32_PLUS_MAGIC: u16 = 0x20b;
const PE_SIGNATURE: u32 = 0x0000_4550;

// Machine-code shapes, written as hex bytes; `??` matches any one byte.
// These are instruction sequences, not RVAs. The rel32 displacements differ
// between builds (and are intentionally ignored), while the entry ABI and the
// surrounding branch/call layout remain stable.
const EFFECT_NAME_PATTERNS: &[&str] = &[
    "41 57 41 56 41 54 56 57 53 48 83 EC 28 4D 89 CE 4C 89 C6 48 89 D3 48 89 CF \
     8B 05 ?? ?? ?? ?? 85 C0 0F 85 ?? ?? ?? ?? 48 8B 05 ?? ?? ?? ?? 48 85 C0 74 ?? \
     4C 8B 3D ?? ?? ?? ?? 48 C1 E0 03 4C 8D 24 C0 49 39 77 18 75 ??",
];

const PARAM_LABEL_PATTERNS: &[&str] = &[
    "41 57 41 56 56 57 53 48 83 EC 30 4C 89 CF 48 89 CE 8A 05 ?? ?? ?? ?? \
     3C 01 0F 85 ?? ?? ?? ?? 4C 89 C3 49 89 D6 E8 ?? ?? ?? ?? 48 85 C0 0F 84 ?? ?? ?? ?? \
     4C 8D 7C 24 20 49 89 07 49 89 57 08 48 89 D1 4C 89 F2 49 89 D8",
    // 0.2.12: registries::param_label now resolves its registry entry through
    // the renderer helper before scanning the id list; the entry grows by
    // `add rdx, 0x10` and retains the same argument registers and ABI.
    "41 57 41 56 56 57 53 48 83 ec ?? 4c 89 cf 48 89 ce 8a 05 ?? ?? ?? ?? \
     3c 01 0f 85 ?? ?? ?? ?? 4c 89 c3 49 89 d6 e8 ?? ?? ?? ?? 48 85 c0 \
     0f 84 ?? ?? ?? ?? 4c 8d 7c 24 ?? 49 89 07 49 89 57 08 48 83 c2 10 \
     48 89 d1 4c 89 f2 49 89 d8 e8 ?? ?? ?? ?? 48 89 c3 4c 89 f9 e8 ?? ?? ?? ?? \
     48 85 db 74 ??",
];

// popup_items: all option lists go through it: built-in definitions, plug-in
// choices supplied through ParamUi, and the timeline's popup helper.
const POPUP_ITEMS_PATTERNS: &[&str] = &[
    "41 57 41 56 41 55 41 54 56 57 55 53 48 81 EC C8 00 00 00 \
     4C 89 CF 4D 89 C6 49 89 D7 48 89 CE 48 8B AC 24 38 01 00 00 \
     48 8B 9C 24 30 01 00 00 48 83 FB 15 0F 85 ?? ?? ?? ?? \
     F3 0F 6F 47 05 66 0F 74 05 ?? ?? ?? ?? F3 0F 6F 0F \
     66 0F 74 0D ?? ?? ?? ?? 66 0F DB C8 66 0F D7 C1 31 C9 \
     3D FF FF 00 00 0F 95 C1",
];

// dialog::registered: gives the UI the active AEX descriptor for a definition.
// It is a leaf function, so it has no unwind entry; the sequence includes the
// ASCII protocol tag and is unique in both tested builds.
const REGISTERED_PATTERNS: &[&str] = &[
    "48 83 79 ?? FF 74 ?? 48 83 79 ?? 0E 75 ?? 48 8B 41 ?? \
     48 BA 62 61 65 2E 61 65 78 2D 48 33 10 49 B8 78 2D 63 6F 6D 70 61 74 \
     4C 33 40 06 49 09 D0 74 ?? 31 C0 C3",
];

// instance_controls: UI-only cache of per-instance ParamUi overrides. Hooking
// it lets us attach a translated button caption without changing plug-in data.
const INSTANCE_CONTROLS_PATTERNS: &[&str] = &[
    "41 57 41 56 41 55 41 54 56 57 55 53 48 81 EC E8 00 00 00 \
     66 44 0F 7F 84 24 D0 00 00 00 66 0F 7F BC 24 C0 00 00 00 \
     66 0F 7F B4 24 B0 00 00 00 48 89 D7 48 89 CB \
     48 8D B4 24 80 00 00 00 48 89 F1 48 89 DA 49 89 F8 \
     E8 ?? ?? ?? ?? 48 8B 06 48 83 F8 FF 0F 84 ?? ?? ?? ??",
];

// Effects & Presets panel: the trait method `ui(&mut self, ui, cx)` is the
// scope inside which effect rows and their group headers are built. Stack
// sizes and allocation registers differ between builds. The first shape
// covers 0.2.7/0.2.10. The second is the 0.2.11 shape: EffectsPanel grew its
// per-query fold state and the search field moved into a helper, so the entry
// saves the panel context in r12 and reaches the expanded-state fields at
// different offsets. The third is the 0.2.12 shape: the same r12 setup and
// field reads remain, while the stack frame and saved rsp slots move
// (0x4d8 -> 0x4e8, saved arguments shift by 0x10). All patterns pin the same
// three-argument entry ABI and each has one unique function start in its build.
const BROWSER_UI_PATTERNS: &[&str] = &[
    "41 57 41 56 41 55 41 54 56 57 55 53 48 81 EC ?? ?? 00 00 \
     4C 89 44 24 58 48 89 D3 49 89 ?? 4C 8B ?? 30 49 83 ?? FF",
    "41 57 41 56 41 55 41 54 56 57 55 53 48 81 EC ?? ?? 00 00 \
     4D 89 C4 48 89 D3 48 89 CD 48 8B 79 ?? 48 83 FF FF \
     4C 89 44 24 ?? 48 89 54 24 ?? 48 89 4C 24 ??",
    "41 57 41 56 41 55 41 54 56 57 55 53 48 81 ec ?? ?? ?? ?? \
     4c 89 44 24 ?? 48 89 d3 49 89 cc 4c 8b 71 48 49 83 fe ff \
     48 89 54 24 ?? 48 89 4c 24 ?? 0f 84 ?? ?? ?? ?? \
     49 8b 44 24 40 48 85 c0 0f 84 ?? ?? ?? ?? 4c 89 e1 4d 8b 64 24 38 48 c1 e0 04",
    // 0.2.13: `listed()` now owns the prepared effect-row cache and the
    // browser's `found` search state, which changes field offsets and the
    // prologue register assignment. The method still saves r8 (cx) before
    // entering `navigate()`; pin that entry ABI and the first field checks.
    "41 57 41 56 41 55 41 54 56 57 55 53 48 81 ec ?? ?? 00 00 \
     4d 89 c5 48 89 d3 49 89 cf 48 8b b9 ?? ?? 00 00 48 83 ff ff \
     4c 89 44 24 ?? 48 89 94 24 ?? 00 00 00 48 89 4c 24 ?? 0f 84 ?? ?? ?? ??",
];

// The iterator that turns plug-in registry entries into effect-browser rows.
// Its Rust ABI writes `Option<Row>` through a hidden sret pointer in rcx and
// takes the iterator state in rdx; the signature pins that layout. The
// built-in AE-directory iterator has a different prologue, so this only marks
// plug-in rows and cannot override BAE's own directory effect names.
const BROWSER_ROWS_PATTERNS: &[&str] = &[
    "41 57 41 56 41 55 41 54 56 57 55 53 48 81 EC E8 00 00 00 \
     48 89 D6 48 89 4C 24 28 48 8B 0A 4C 8B 62 08 48 8B 5A 10 \
     48 8D 3D ?? ?? ?? ?? 48 89 5C 24 20 4C 39 E1 0F 84 ?? ?? ?? ??",
    // 0.2.13: the plugin-row iterator now also calls the shared row builder,
    // so its stack frame shrinks and it saves the iterator state in rdi.
    // It still consumes 0x48-byte registry entries and writes a Row through
    // the hidden sret pointer (rcx), which is the ABI this hook relies on.
    "41 57 41 56 41 55 41 54 56 57 55 53 48 83 ec ?? \
     48 89 d7 48 89 ce 48 8b 0a 4c 8b 6a 08 48 8b 5a 10 \
     4c 39 e9 74 ?? 48 8d 69 48 48 89 2f",
];

// 0.2.13 `effects::browser::listed()` whose returned `Arc<[Row]>` is cached in
// a thread-local keyed by the registry generation and host language. The long
// prologue and per-frame lookup distinguish it from the older browser entry and
// the effect-row iterator. The final part pins the native-TLS lookup used to
// locate that cache without touching the host language.
const BROWSER_LISTED_PATTERNS: &[&str] = &[
    "41 57 41 56 41 55 41 54 56 57 55 53 48 81 EC F8 01 00 00 \
     48 89 CE E8 ?? ?? ?? ?? 49 89 C6 48 85 C0 74 ?? F0 48 FF 0A \
     75 ?? 48 89 D1 E8 ?? ?? ?? ?? 49 8D 4E 10 E8 ?? ?? ?? ?? \
     48 89 C7 EB ?? 31 FF 8A 05 ?? ?? ?? ?? 3C 01 0F 94 C3 \
     8B 05 ?? ?? ?? ?? 65 48 8B 0C 25 58 00 00 00 48 8B 04 C1 \
     4C 8D A0 ?? ?? ?? ??",
];

// bae_ui::i18n::tr(&str) -> &str. The browser calls this wrapper directly for
// both effect rows and category labels; it registers the shell strings and
// tail-jumps to bae_i18n::tr. Pinning only this wrapper keeps the new name
// lookup away from parameter labels, which call bae_i18n::tr directly.
const UI_TR_PATTERNS: &[&str] = &[
    "56 57 48 83 EC 28 48 89 D6 48 89 CF 8A 05 ?? ?? ?? ?? \
     3C 01 75 ?? E8 ?? ?? ?? ?? 48 89 F9 48 89 F2 48 83 C4 28 \
     5F 5E E9 ?? ?? ?? ??",
];

// Timeline panel wrapper: `Panel::ui(&mut self, ui, cx)`. The timeline keeps
// its built rows, including their localized labels, in a `RowsCache`. That
// cache notices project/session/view changes but not our out-of-process
// dictionary switches, so this entry lets the Hook make it stale without
// reading any private field. The stack size is wildcarded because it differs
// between the 0.2.7/0.2.10/0.2.11 builds; the register setup and the first
// reference-count operation are one unique function start in each of them.
const TIMELINE_UI_PATTERNS: &[&str] = &[
    "41 57 41 56 41 55 41 54 56 57 55 53 48 81 EC ?? ?? 00 00 \
     4C 89 C7 49 89 D7 48 89 CB 49 8B 48 28 E8 ?? ?? ?? ?? \
     48 85 C0 74 ?? 48 8B 30 F0 48 FF 06",
];

// `TimelinePanel::toggle(&mut self, id: &str)`. It only inserts/removes `id`
// in the set of expanded row ids. Hooking is not needed: calling it with two
// reserved, non-row ids alternates that set between calls, which is one of
// the values `RowsCache` compares before reusing its cached rows. The two ids
// never match a layer or group, so the visible expansion state is unchanged.
const TIMELINE_TOGGLE_PATTERNS: &[&str] = &[
    "41 56 56 57 53 48 83 EC ?? 4C 89 C6 48 89 D3 48 89 CF \
     48 81 C7 ?? ?? 00 00 48 89 F9 E8 ?? ?? ?? ?? 84 C0 75 ?? \
     48 85 F6",
];

// `TimelinePanel::open_all(&mut self, stage, layer, id, open)`. 0.2.12
// inlines the tiny private `toggle`, so it has no callable function start.
// This method remains out of line: with a non-row id it only adds or removes
// that id in the expanded set after building the (here empty) property tree
// of the pseudo-root path. It gives the same cache invalidation without
// touching the private HashSet layout. The stack-read argument and frame
// size are wildcarded; the repository and saved-argument layout is pinned.
const TIMELINE_OPEN_ALL_PATTERNS: &[&str] = &[
    "41 57 41 56 41 55 41 54 56 57 53 48 81 ec ?? ?? ?? ?? \
     4d 89 cf 4c 89 c3 48 89 ce 48 8b bc 24 ?? ?? ?? ?? \
     48 8d 4c 24 ?? e8 ?? ?? ?? ?? 48 3b 7b 08 75 ?? \
     48 8b 13 48 83 c2 10 4c 89 f9 49 89 f8 e8 ?? ?? ?? ?? \
     85 c0 74 ?? 48 8b 4c 24 ?? 48 8b 54 24 ?? 4d 89 f8 49 89 f9 \
     e8 ?? ?? ?? ?? 48 85 ff",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Resolution {
    pub effect_name: Option<usize>,
    pub param_label: Option<usize>,
    pub popup_items: Option<usize>,
    pub registered: Option<usize>,
    pub instance_controls: Option<usize>,
    pub browser_ui: Option<usize>,
    pub browser_cache_refresh: bool,
    pub browser_rows: Option<usize>,
    pub browser_listed: Option<usize>,
    pub ui_tr: Option<usize>,
    pub timeline_ui: Option<usize>,
    pub timeline_toggle: Option<usize>,
    pub timeline_open_all: Option<usize>,
    pub errors: u32,
}

unsafe fn u16_at(base: *const u8, offset: usize) -> Option<u16> {
    unsafe { Some(std::ptr::read_unaligned(base.add(offset).cast::<u16>())) }
}

unsafe fn u32_at(base: *const u8, offset: usize) -> Option<u32> {
    unsafe { Some(std::ptr::read_unaligned(base.add(offset).cast::<u32>())) }
}

fn parse_pattern(text: &str) -> Option<Vec<Option<u8>>> {
    let mut pattern = Vec::new();
    for token in text.split_whitespace() {
        if token == "??" {
            pattern.push(None);
        } else {
            if token.len() != 2 {
                return None;
            }
            pattern.push(Some(u8::from_str_radix(token, 16).ok()?));
        }
    }
    (!pattern.is_empty()).then_some(pattern)
}

fn matches_at(image: &[u8], at: usize, pattern: &[Option<u8>]) -> bool {
    pattern
        .iter()
        .enumerate()
        .all(|(index, expected)| expected.is_none_or(|byte| image[at + index] == byte))
}

/// Returns at most two matching offsets. One unique match is required to hook.
fn find_candidates(image: &[u8], pattern: &[Option<u8>]) -> Vec<usize> {
    if pattern.is_empty() || pattern.len() > image.len() {
        return Vec::new();
    }
    let anchor_len = pattern
        .iter()
        .take_while(|byte| byte.is_some())
        .count();
    if anchor_len == 0 {
        return Vec::new();
    }
    let anchor: Vec<u8> = pattern[..anchor_len]
        .iter()
        .map(|byte| byte.expect("anchor bytes are fixed"))
        .collect();
    let mut hits = Vec::new();
    let mut from = 0usize;
    while from + anchor_len <= image.len() {
        let Some(relative) = image[from..]
            .windows(anchor_len)
            .position(|window| window == anchor.as_slice())
        else {
            break;
        };
        let at = from + relative;
        if at + pattern.len() > image.len() {
            break;
        }
        if matches_at(image, at, pattern) {
            hits.push(at);
            if hits.len() > 1 {
                return hits;
            }
        }
        from = at + 1;
    }
    hits
}

/// Reads the unwind directory for this image. It is what lets us reject a
/// signature hit in the middle of unrelated code. A missing table is not
/// fatal: a unique match in an executable section is still accepted.
unsafe fn function_size_at(base: *const u8, table: Option<(usize, usize)>, rva: usize) -> Option<u32> {
    let (table_rva, table_size) = table?;
    let mut offset = 0usize;
    while offset + 12 <= table_size {
        let entry = table_rva + offset;
        let begin = unsafe { u32_at(base, entry)? as usize };
        let end = unsafe { u32_at(base, entry + 4)? as usize };
        if begin == rva {
            return (end > begin).then_some((end - begin) as u32);
        }
        // Entries are sorted by BeginAddress on official Windows images. Do
        // not rely on that if a future linker changes ordering.
        offset += 12;
    }
    None
}

struct Sections {
    count: usize,
    table_offset: usize,
    image_size: usize,
}

unsafe fn pe_sections(base: *const u8) -> Option<(Sections, Option<(usize, usize)>)> {
    if unsafe { u16_at(base, 0)? } != 0x5a4d {
        return None;
    }
    let pe_offset = unsafe { u32_at(base, 0x3c)? } as usize;
    if pe_offset < 0x40 || pe_offset > 0x0100_0000 {
        return None;
    }
    if unsafe { u32_at(base, pe_offset)? } != PE_SIGNATURE {
        return None;
    }
    let coff = pe_offset + 4;
    if unsafe { u16_at(base, coff)? } != IMAGE_FILE_MACHINE_AMD64 {
        return None;
    }
    let count = unsafe { u16_at(base, coff + 2)? } as usize;
    let optional_size = unsafe { u16_at(base, coff + 16)? } as usize;
    let optional = coff + 20;
    if count == 0 || optional_size < 112 || unsafe { u16_at(base, optional)? } != PE32_PLUS_MAGIC {
        return None;
    }
    let image_size = unsafe { u32_at(base, optional + 56)? } as usize;
    let directory_count = unsafe { u32_at(base, optional + 108)? } as usize;
    let mut table = None;
    if directory_count > 3 {
        let directory = optional + 112 + 3 * 8;
        let rva = unsafe { u32_at(base, directory)? } as usize;
        let size = unsafe { u32_at(base, directory + 4)? } as usize;
        if rva != 0
            && size >= 12
            && rva.checked_add(size).is_some_and(|end| end <= image_size)
        {
            table = Some((rva, size));
        }
    }
    Some((
        Sections {
            count,
            table_offset: optional + optional_size,
            image_size,
        },
        table,
    ))
}

fn resolve_one(
    patterns: &[&str],
    sections: &[(usize, &[u8])],
    base: *const u8,
    table: Option<(usize, usize)>,
    require_unwind: bool,
) -> Option<usize> {
    for pattern_text in patterns {
        let Some(pattern) = parse_pattern(pattern_text) else {
            continue;
        };
        let mut candidates: Vec<usize> = Vec::new();
        for &(section_rva, image) in sections {
            for offset in find_candidates(image, &pattern) {
                candidates.push(section_rva + offset);
                if candidates.len() > 1 {
                    break;
                }
            }
            if candidates.len() > 1 {
                break;
            }
        }
        if candidates.len() != 1 {
            continue;
        }
        let rva = candidates[0];
        let valid = if table.is_some() && require_unwind {
            unsafe { function_size_at(base, table, rva) }.is_some_and(|size| size >= pattern.len() as u32)
        } else {
            true
        };
        if valid {
            return Some(rva);
        }
    }
    None
}

/// Locates the two entry points in the main module at `base` (the image
/// loaded at runtime, not a file on disk).
pub unsafe fn resolve(base: *const u8) -> Resolution {
    let mut result = Resolution {
        effect_name: None,
        param_label: None,
        popup_items: None,
        registered: None,
        instance_controls: None,
        browser_ui: None,
        browser_cache_refresh: false,
        browser_rows: None,
        browser_listed: None,
        ui_tr: None,
        timeline_ui: None,
        timeline_toggle: None,
        timeline_open_all: None,
        errors: RESOLVE_IMAGE_ERROR,
    };
    if base.is_null() {
        return result;
    }
    let Some((layout, table)) = (unsafe { pe_sections(base) }) else {
        return result;
    };
    let mut sections: Vec<(usize, &[u8])> = Vec::new();
    for index in 0..layout.count {
        let header = layout.table_offset + index * 40;
        let Some(characteristics) = (unsafe { u32_at(base, header + 36) }) else {
            continue;
        };
        if characteristics & IMAGE_SCN_MEM_EXECUTE == 0 {
            continue;
        }
        let Some(virtual_size) = (unsafe { u32_at(base, header + 8) }) else {
            continue;
        };
        let Some(virtual_address) = (unsafe { u32_at(base, header + 12) }) else {
            continue;
        };
        let start = virtual_address as usize;
        let size = virtual_size as usize;
        if start == 0
            || size == 0
            || start.checked_add(size).is_none_or(|end| end > layout.image_size)
        {
            continue;
        }
        let image = unsafe { std::slice::from_raw_parts(base.add(start), size) };
        sections.push((start, image));
    }
    if sections.is_empty() {
        return result;
    }

    result.effect_name = resolve_one(EFFECT_NAME_PATTERNS, &sections, base, table, true);
    result.param_label = resolve_one(PARAM_LABEL_PATTERNS, &sections, base, table, true);
    result.popup_items = resolve_one(POPUP_ITEMS_PATTERNS, &sections, base, table, true);
    result.registered = resolve_one(REGISTERED_PATTERNS, &sections, base, table, false);
    result.instance_controls =
        resolve_one(INSTANCE_CONTROLS_PATTERNS, &sections, base, table, true);
    result.browser_ui = resolve_one(BROWSER_UI_PATTERNS, &sections, base, table, true);
    // Only the 0.2.13-shaped browser caches translated rows under the host
    // language. Older builds rebuild rows each frame, so flipping the host
    // language there would be an unnecessary visual change.
    let cached_browser_ui = resolve_one(&BROWSER_UI_PATTERNS[3..], &sections, base, table, true);
    result.browser_cache_refresh =
        cached_browser_ui.is_some() && cached_browser_ui == result.browser_ui;
    result.browser_rows = resolve_one(BROWSER_ROWS_PATTERNS, &sections, base, table, true);
    result.browser_listed = resolve_one(BROWSER_LISTED_PATTERNS, &sections, base, table, true);
    result.ui_tr = resolve_one(UI_TR_PATTERNS, &sections, base, table, true);
    result.timeline_ui = resolve_one(TIMELINE_UI_PATTERNS, &sections, base, table, true);
    result.timeline_toggle = resolve_one(TIMELINE_TOGGLE_PATTERNS, &sections, base, table, true);
    result.timeline_open_all =
        resolve_one(TIMELINE_OPEN_ALL_PATTERNS, &sections, base, table, true);
    result.errors = 0;
    if result.effect_name.is_none() {
        result.errors |= RESOLVE_EFFECT_MISSING;
    }
    if result.param_label.is_none() {
        result.errors |= RESOLVE_PARAM_MISSING;
    }
    if result.popup_items.is_none() {
        result.errors |= RESOLVE_POPUP_MISSING;
    }
    if result.registered.is_none() {
        result.errors |= RESOLVE_REGISTERED_MISSING;
    }
    if result.instance_controls.is_none() {
        result.errors |= RESOLVE_INSTANCE_CONTROLS_MISSING;
    }
    if result.browser_ui.is_none() {
        result.errors |= RESOLVE_BROWSER_UI_MISSING;
    }
    if result.browser_rows.is_none() {
        result.errors |= RESOLVE_BROWSER_ROWS_MISSING;
    }
    if result.browser_cache_refresh && result.browser_listed.is_none() {
        result.errors |= RESOLVE_BROWSER_LISTED_MISSING;
    }
    if result.ui_tr.is_none() {
        result.errors |= RESOLVE_UI_TR_MISSING;
    }
    if result.timeline_ui.is_none() {
        result.errors |= RESOLVE_TIMELINE_UI_MISSING;
    }
    // 0.2.12 inlined `toggle`. `open_all` is an equivalent cache invalidation
    // path for the timeline hook, so only report a missing toggle when neither
    // helper is available.
    if result.timeline_toggle.is_none() && result.timeline_open_all.is_none() {
        result.errors |= RESOLVE_TIMELINE_TOGGLE_MISSING;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patterns_contain_fixed_anchors_and_wildcards() {
        let pattern = parse_pattern(EFFECT_NAME_PATTERNS[0]).unwrap();
        assert_eq!(pattern.len(), 72);
        assert!(pattern.iter().any(Option::is_none));
        assert_eq!(parse_pattern(PARAM_LABEL_PATTERNS[0]).unwrap().len(), 72);
        assert_eq!(parse_pattern(PARAM_LABEL_PATTERNS[1]).unwrap().len(), 97);
        assert_eq!(parse_pattern(POPUP_ITEMS_PATTERNS[0]).unwrap().len(), 100);
        assert_eq!(parse_pattern(REGISTERED_PATTERNS[0]).unwrap().len(), 53);
        assert_eq!(parse_pattern(INSTANCE_CONTROLS_PATTERNS[0]).unwrap().len(), 88);
        assert_eq!(parse_pattern(BROWSER_UI_PATTERNS[0]).unwrap().len(), 38);
        assert_eq!(parse_pattern(BROWSER_UI_PATTERNS[1]).unwrap().len(), 51);
        assert_eq!(parse_pattern(BROWSER_UI_PATTERNS[2]).unwrap().len(), 80);
        assert_eq!(parse_pattern(BROWSER_ROWS_PATTERNS[0]).unwrap().len(), 59);
        assert_eq!(parse_pattern(BROWSER_LISTED_PATTERNS[0]).unwrap().len(), 102);
        assert_eq!(parse_pattern(UI_TR_PATTERNS[0]).unwrap().len(), 44);
        assert_eq!(parse_pattern(TIMELINE_UI_PATTERNS[0]).unwrap().len(), 49);
        assert_eq!(parse_pattern(TIMELINE_TOGGLE_PATTERNS[0]).unwrap().len(), 40);
        assert_eq!(parse_pattern(TIMELINE_OPEN_ALL_PATTERNS[0]).unwrap().len(), 97);
        assert_eq!(find_candidates(&[0, 1, 2, 3], &[Some(2), Some(1)]), Vec::<usize>::new());
    }

    #[test]
    fn candidate_search_ignores_wildcard_values() {
        let pattern = parse_pattern("41 57 ?? 48 83").unwrap();
        assert_eq!(find_candidates(&[0, 0x41, 0x57, 0x99, 0x48, 0x83, 0], &pattern), vec![1]);
    }
}
