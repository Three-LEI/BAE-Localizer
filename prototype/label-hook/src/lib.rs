//! Context-aware label hook for the BetterEffects (BAE) CEP localizer.
//!
//! The DLL hooks BAE's identity-rich label and control paths:
//! - effect names: `match_name`;
//! - parameter/group labels: `match_name`, `EffectParamDef::id`, role, and
//!   canonical source text;
//! - popup lists: effect identity, parameter id, 1-based choice index, raw item;
//! - plug-in button captions: effect identity, parameter id, raw caption;
//! - Effects & Presets browser rows and groups: the name dictionary's effect
//!   branch (through a raw display-name index) and its category branch.
//! - Timeline row refresh: invalidates BAE's cached outline labels when the
//!   switches or dictionary generation change, without touching project data.
//!
//! Dictionaries live outside the BAE installation. The built-in pack is
//! embedded at build time; an optional user dictionary overrides matching keys.
//! Entries hold separate Chinese and English fields. The panel chooses the
//! target language, while BAE may itself be running in either language. A
//! missing translation always falls back to BAE's own current text.

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use std::ffi::c_void;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};

use bae_aex_host::ipc::{ParamControls, ParamUi};
use bae_model::{EffectDef, EffectParamDef, ParamKind, PrimPath, Stage};

mod resolve;

const FLAG_MASTER: u32 = 1;
const FLAG_NAMES: u32 = 2;
const FLAG_PARAMS: u32 = 4;

const LANGUAGE_RAW: u32 = 0;
const LANGUAGE_ZH: u32 = 1;
const LANGUAGE_EN: u32 = 2;

// Bumped when the shared-state or lookup contract changes. The bridge refuses
// to drive an older DLL that is still loaded in a running BAE process.
const HOOK_ABI_VERSION: u32 = 7;
const INIT_READY: u32 = 0x484F_4B31; // "HOK1"
const INIT_FAILED: u32 = 0x4552_5231; // "ERR1"
const RESOLVE_HOOK_INIT_FAILED: u32 = 64;
const RESOLVE_EFFECT_HOOK_FAILED: u32 = 128;
const RESOLVE_PARAM_HOOK_FAILED: u32 = 256;
const RESOLVE_POPUP_HOOK_FAILED: u32 = 512;
const RESOLVE_REGISTERED_HOOK_FAILED: u32 = 1024;
const RESOLVE_INSTANCE_HOOK_FAILED: u32 = 2048;
const RESOLVE_BROWSER_UI_HOOK_FAILED: u32 = 4096;
const RESOLVE_BROWSER_ROWS_HOOK_FAILED: u32 = 8192;
const RESOLVE_UI_TR_HOOK_FAILED: u32 = 16384;
const RESOLVE_TIMELINE_UI_HOOK_FAILED: u32 = 32768;
const RESOLVE_BROWSER_LISTED_HOOK_FAILED: u32 = 65536;

const BUILTIN_JSON: &str = include_str!("../../cep-panel/dictionary/builtin.json");
const BUILTIN_CONTROLS_JSON: &str =
    include_str!("../../cep-panel/dictionary/builtin-controls.json");

type EffectNameFn = unsafe fn(&str, Option<&EffectDef>) -> String;
type ParamLabelFn = unsafe fn(&str, &EffectParamDef) -> String;
// The release build promotes the read-only `EffectDef` reference to its
// `match_name: &str` field in this private helper's machine-code ABI. The
// signature resolver pins that exact register/stack layout and disables the
// hook on any build that does not match.
type PopupItemsFn = unsafe fn(&Stage, &PrimPath, &str, &EffectParamDef) -> Vec<String>;
type RegisteredFn = unsafe fn(&EffectDef) -> *mut c_void;
type InstanceControlsFn = unsafe fn(&Stage, &PrimPath) -> Option<Rc<ParamControls>>;
// Effects & Presets panel: `effects::browser::impl$5::ui(&mut self, ui, cx)`.
type BrowserUiFn = unsafe fn(*mut c_void, *mut c_void, *mut c_void);
// Iterator over plug-in registry entries -> browser Row. `Option<Row>` is
// returned through a hidden sret pointer in rcx; rdx is the iterator state.
// We only forward both pointers and never inspect Row.
type BrowserRowsFn = unsafe fn(*mut c_void, *mut c_void);
// 0.2.13 `effects::browser::listed(&Resources) -> Arc<[Row]>`. Rust's
// ScalarPair ABI returns the Arc reference and slice length in rax/rdx.
type BrowserListedFn = unsafe fn(*mut c_void) -> (*mut c_void, usize);
// bae_ui::i18n::tr(&str) -> &str.
type UiTrFn = unsafe fn(&str) -> &str;
// Timeline panel: `timeline::impl$10::ui(&mut self, ui, cx)`, same ABI as the
// browser panel entry.
type TimelineUiFn = unsafe fn(*mut c_void, *mut c_void, *mut c_void);
// `TimelinePanel::toggle(&mut self, id: &str)`: rcx is the panel, rdx/r8 are
// the fat pointer of the reserved refresh id below.
type TimelineToggleFn = unsafe fn(*mut c_void, &str);
// 0.2.12 inlined `toggle`. `TimelinePanel::open_all(&mut self, stage, layer,
// id, open)` kept an out-of-line function start. With the pseudo-root path
// and a reserved id it adds/removes only that id from the expanded set.
type TimelineOpenAllFn = unsafe fn(*mut c_void, *const c_void, &PrimPath, &str, bool);

static ORIG_EFFECT_NAME: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static ORIG_PARAM_LABEL: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static ORIG_POPUP_ITEMS: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static ORIG_REGISTERED: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static ORIG_INSTANCE_CONTROLS: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static ORIG_BROWSER_UI: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static ORIG_BROWSER_ROWS: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static ORIG_BROWSER_LISTED: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static ORIG_UI_TR: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static ORIG_TIMELINE_UI: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static TIMELINE_TOGGLE: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static TIMELINE_OPEN_ALL: AtomicPtr<c_void> = AtomicPtr::new(std::ptr::null_mut());
static STATE_BASE: AtomicPtr<u8> = AtomicPtr::new(std::ptr::null_mut());
static STARTED: AtomicBool = AtomicBool::new(false);
static BROWSER_NAMES_READY: AtomicBool = AtomicBool::new(false);
static TIMELINE_REFRESH_READY: AtomicBool = AtomicBool::new(false);
static LISTED_CACHE_SEEN: AtomicBool = AtomicBool::new(false);
static LAST_LISTED_GENERATION: AtomicU32 = AtomicU32::new(u32::MAX - 1);
static LAST_LISTED_NAMES_ENABLED: AtomicBool = AtomicBool::new(false);
static LISTED_CACHE_LAYOUT: OnceLock<ListedCacheLayout> = OnceLock::new();

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct ListedCacheLayout {
    /// Address of the `_tls_index`-style u32 used by the compiled function.
    tls_index_address: usize,
    /// Offset of `RefCell<Option<Listed>>` inside the current thread's TLS block.
    cell_offset: usize,
}

// `PanelContext::stage` is field 5 of the 0.2.12 live panel context (size 72).
// The offset is read only by the open_all fallback, selected solely when the
// 0.2.12-only open_all signature matched and `toggle` no longer exists.
// Unlike the instruction signatures this is not version-agnostic; a future
// build that inlines toggle again needs a new compatibility review.
const TIMELINE_PANEL_CONTEXT_STAGE_OFFSET: usize = 0x18;

static DICTIONARY: OnceLock<RwLock<Arc<Dictionary>>> = OnceLock::new();
static DICTIONARY_GENERATION: AtomicU32 = AtomicU32::new(u32::MAX);
static DICTIONARY_RELOAD: Mutex<()> = Mutex::new(());
static CAPTURE_SEEN: OnceLock<Mutex<HashSet<(String, String, String)>>> = OnceLock::new();

/// What an effect definition that belongs to a plug-in tells capture about
/// its owner. Built-in BAE effects have `plugin: None`; AEX and BAE plug-in
/// effects carry one. Keeping this small snapshot lets parameter callbacks
/// (which only receive the match name) retain the effect name, category and
/// plug-in id for the capture list.
#[derive(Clone, Debug, PartialEq, Eq)]
struct CapturedPluginEffect {
    name: String,
    category: String,
    plugin_id: String,
}

static CAPTURE_PLUGIN_EFFECTS: OnceLock<RwLock<HashMap<String, CapturedPluginEffect>>> =
    OnceLock::new();

fn capture_plugin_effects() -> &'static RwLock<HashMap<String, CapturedPluginEffect>> {
    CAPTURE_PLUGIN_EFFECTS.get_or_init(|| RwLock::new(HashMap::new()))
}

fn remember_plugin_effect(def: &EffectDef) {
    let Some(plugin) = &def.plugin else {
        return;
    };
    let info = CapturedPluginEffect {
        name: def.name.clone(),
        category: def.category.clone(),
        plugin_id: plugin.id.clone(),
    };
    let mut effects = capture_plugin_effects()
        .write()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if effects.get(&def.match_name) != Some(&info) {
        effects.insert(def.match_name.clone(), info);
    }
}

fn is_runtime_plugin_effect(match_name: &str) -> bool {
    capture_plugin_effects()
        .read()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .contains_key(match_name)
}

fn capture_plugin_effect(match_name: &str) -> Option<CapturedPluginEffect> {
    capture_plugin_effects()
        .read()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .get(match_name)
        .cloned()
}

thread_local! {
    /// Set by `dialog::registered` for the Effect Controls pass and consumed
    /// by the UI-only `instance_controls` wrapper. This keeps button caption
    /// overrides scoped to the effect currently being drawn, without touching
    /// the project's AEX UI state or the data sent back to plug-ins.
    static BUTTON_SCOPE: RefCell<Option<String>> = const { RefCell::new(None) };

    /// True only while BAE's Effects & Presets panel is drawing. Category
    /// labels are looked up only in this scope; parameter labels elsewhere
    /// never consult the browser name branches.
    static IN_EFFECTS_BROWSER: Cell<bool> = const { Cell::new(false) };

    /// True while the plug-in-registry iterator is building one effect row.
    /// This is the only name surface allowed to use the match_name-keyed
    /// effect dictionary through its raw display-name index, so BAE's own AE
    /// directory effect names are never overridden.
    static IN_PLUGIN_EFFECT_ROW: Cell<bool> = const { Cell::new(false) };
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn OpenFileMappingW(
        dw_desired_access: u32,
        b_inherit_handle: i32,
        lp_name: *const u16,
    ) -> *mut c_void;
    fn MapViewOfFile(
        h_file_mapping_object: *mut c_void,
        dw_desired_access: u32,
        dw_file_offset_high: u32,
        dw_file_offset_low: u32,
        dw_number_of_bytes_to_map: usize,
    ) -> *mut c_void;
    fn GetModuleHandleW(lp_module_name: *const u16) -> *mut c_void;
    fn GetCurrentProcessId() -> u32;
}

unsafe extern "C" {
    fn MH_Initialize() -> i32;
    fn MH_CreateHook(
        p_target: *mut c_void,
        p_detour: *mut c_void,
        pp_original: *mut *mut c_void,
    ) -> i32;
    fn MH_EnableHook(p_target: *mut c_void) -> i32;
}

// ---------------------------------------------------------------------------
// Shared state (a 4 KiB mapping per BAE process).
//
//   0  u32 magic ("BAEH")
//   4  u32 flags: bit 0 master, bit 1 names, bit 2 parameters
//   8  u32 reserved (former address-profile selector)
//  12  u32 target language: 0 raw, 1 Chinese, 2 English
//  16  u32 reserved (former selftest command)
//  20  u32 reserved (former selftest result)
//  24  u32 effect_name calls
//  28  u32 param_label calls
//  32  u32 dictionary hits
//  36  u32 dictionary generation
//  40  u32 hook initialization status
//  44  u32 hook ABI version
//  48  u32 resolved capability mask
//        (1 effect_name, 2 param_label, 4 popup lists, 8 plug-in button captions)
//  52  u32 resolved effect_name RVA (0 when unavailable)
//  56  u32 resolved param_label RVA (0 when unavailable)
//  60  u32 resolver/install diagnostic bits
//  64  u32 resolved popup_items RVA
//  68  u32 resolved dialog::registered RVA
//  72  u32 resolved instance_controls RVA
//  76  u32 popup_items calls
//  80  u32 popup option overrides
//  84  u32 instance_controls calls
//  88  u32 button caption overrides applied
//  92  u32 resolved Effects & Presets panel ui RVA
//  96  u32 resolved plug-in effect-row iterator RVA
//  100 u32 resolved bae_ui::i18n::tr RVA
//  104 u32 browser name-scope lookups
//  108 u32 browser name/category overrides returned
//  112 u32 resolved TimelinePanel::ui RVA
//  116 u32 resolved TimelinePanel::toggle RVA (called, not hooked)
//  120 u32 timeline row-cache refresh requests
//  124 u32 plug-in effect-row iterator calls (browser row-cache builds)
//  128 u32 browser row-cache invalidations
// ---------------------------------------------------------------------------

fn state_u32(offset: usize) -> u32 {
    let base = STATE_BASE.load(Ordering::Acquire);
    if base.is_null() {
        0
    } else {
        unsafe { std::ptr::read_volatile(base.add(offset).cast::<u32>()) }
    }
}

fn state_write_u32(offset: usize, value: u32) {
    let base = STATE_BASE.load(Ordering::Acquire);
    if !base.is_null() {
        unsafe { std::ptr::write_volatile(base.add(offset).cast::<u32>(), value) };
    }
}

fn bump_counter(offset: usize) {
    let base = STATE_BASE.load(Ordering::Acquire);
    if !base.is_null() {
        unsafe {
            let cell = base.add(offset).cast::<u32>();
            let old = std::ptr::read_volatile(cell);
            std::ptr::write_volatile(cell, old.wrapping_add(1));
        }
    }
}

fn names_enabled() -> bool {
    let flags = state_u32(4);
    flags & FLAG_MASTER != 0 && flags & FLAG_NAMES != 0
}

fn params_enabled() -> bool {
    let flags = state_u32(4);
    flags & FLAG_MASTER != 0 && flags & FLAG_PARAMS != 0
}

fn target_language() -> u32 {
    match state_u32(12) {
        LANGUAGE_ZH => LANGUAGE_ZH,
        LANGUAGE_EN => LANGUAGE_EN,
        _ => LANGUAGE_RAW,
    }
}

// ---------------------------------------------------------------------------
// Versioned bilingual dictionaries (schema v2 and v3).
//
// Effects:    match_name -> { zh?: String, en?: String }
// Parameters: canonical source -> { zh?: String, en?: String } (public)
// Ambiguities: (effect match_name, canonical source) -> { zh?: String, en?: String }
// Legacy identity records remain as an exact, plugin+parameter scoped fallback.
//
// The name, public-parameter and ambiguous-parameter tables are distinct.
// A plugin-specific ambiguous term is always checked before the public term.
// There is no cross-table fallback between names and parameters. The canonical
// parameter source is the definition's original `param.name` (for example
// "Brightness"), not BAE's already localized label ("亮度").
// ---------------------------------------------------------------------------

#[derive(Clone, Default)]
struct LocalizedText {
    zh: Option<String>,
    en: Option<String>,
}

impl LocalizedText {
    fn merge(&mut self, other: LocalizedText) {
        if other.zh.is_some() {
            self.zh = other.zh;
        }
        if other.en.is_some() {
            self.en = other.en;
        }
    }

    fn for_language(&self, language: u32) -> Option<&str> {
        match language {
            LANGUAGE_ZH => self.zh.as_deref(),
            LANGUAGE_EN => self.en.as_deref(),
            _ => None,
        }
    }
}

#[derive(Default)]
struct Dictionary {
    effects: HashMap<String, LocalizedText>,
    /// Canonical displayed English source for each effect `match_name`. The
    /// Effect Controls path keys by match_name; only the browser needs this
    /// reverse index because BAE exposes its row text, not the definition.
    effect_sources: HashMap<String, String>,
    parameters: HashMap<(String, u32, String, Option<u32>, String), LocalizedText>,
    /// Common parameter vocabulary shared by all plug-ins, keyed by raw source.
    public_parameters: HashMap<String, LocalizedText>,
    /// Plug-in specific overrides, keyed by effect match_name and raw source.
    ambiguous_parameters: HashMap<String, HashMap<String, LocalizedText>>,
    /// Name dictionary branch for plug-in category/group labels.
    categories: HashMap<String, LocalizedText>,
    /// Prepared exact-source index for plugin effect rows in the browser. A
    /// source shared by effects with conflicting translations is omitted for
    /// that language instead of guessing.
    browser_effect_names: HashMap<String, LocalizedText>,
    /// Secondary index for the UI-only button caption override. Every group is
    /// still keyed by effect (`match_name`) and parameter id; `label_source`
    /// is the raw row label used only if the row has no ParamUi entry yet.
    button_groups: HashMap<String, Vec<ButtonParamGroup>>,
}

struct ButtonRule {
    source: String,
    text: LocalizedText,
}

struct ButtonParamGroup {
    param_id: u32,
    label_source: Option<String>,
    label_text: Option<LocalizedText>,
    rules: Vec<ButtonRule>,
}

/// Persistent deletion mask from a schema v3 `user.json`. It is a user-layer
/// operation applied before that file's ordinary entries, so an explicit
/// same-key translation in the same file can restore a deleted key.
#[derive(Debug, Default, PartialEq, Eq)]
struct DeletedEntries {
    effects: Vec<String>,
    categories: Vec<String>,
    parameters: Vec<String>,
    ambiguous_parameters: Vec<(String, String)>,
}

impl DeletedEntries {
    fn is_empty(&self) -> bool {
        self.effects.is_empty()
            && self.categories.is_empty()
            && self.parameters.is_empty()
            && self.ambiguous_parameters.is_empty()
    }
}

impl ButtonParamGroup {
    /// Language-appropriate row label for a synthetic UI entry. In normal
    /// mode `param_label` translates the raw label; an inserted `ParamUi`
    /// bypasses that call in some panels, so the inserted name must already
    /// be in the panel's current language.
    fn row_label(&self, language: u32) -> Option<&str> {
        self.label_text
            .as_ref()
            .and_then(|text| text.for_language(language))
            .or(self.label_source.as_deref())
    }
}

/// The common value of one language across every effect sharing a raw browser
/// name. A missing or conflicting value yields `None`.
fn common_localized(texts: &[LocalizedText], pick_zh: bool) -> Option<String> {
    let mut value: Option<&str> = None;
    for text in texts {
        let next = if pick_zh {
            text.zh.as_deref()?
        } else {
            text.en.as_deref()?
        };
        match value {
            None => value = Some(next),
            Some(previous) if previous == next => {}
            Some(_) => return None,
        }
    }
    value.map(str::to_owned)
}

impl Dictionary {
    fn merge(&mut self, other: Dictionary) {
        for (key, value) in other.effects {
            self.effects.entry(key).or_default().merge(value);
        }
        for (key, value) in other.parameters {
            self.parameters.entry(key).or_default().merge(value);
        }
        for (key, value) in other.public_parameters {
            self.public_parameters.entry(key).or_default().merge(value);
        }
        for (plugin, sources) in other.ambiguous_parameters {
            let target = self.ambiguous_parameters.entry(plugin).or_default();
            for (source, value) in sources {
                target.entry(source).or_default().merge(value);
            }
        }
        for (key, source) in other.effect_sources {
            self.effect_sources.insert(key, source);
        }
        for (key, value) in other.categories {
            self.categories.entry(key).or_default().merge(value);
        }
        self.browser_effect_names.clear();
        self.button_groups.clear();
    }

    /// Removes entries named by the user's persistent deletion mask. The
    /// deletion applies to all underlying layers loaded so far, including the
    /// legacy identity table. Both prepared caches are invalidated here and
    /// must be rebuilt after later merges (just like after a normal merge).
    fn apply_deleted(&mut self, deleted: &DeletedEntries) {
        if deleted.is_empty() {
            return;
        }
        for match_name in &deleted.effects {
            self.effects.remove(match_name);
            self.effect_sources.remove(match_name);
        }
        for source in &deleted.categories {
            self.categories.remove(source);
        }
        if !deleted.parameters.is_empty() {
            let sources: HashSet<&str> = deleted.parameters.iter().map(String::as_str).collect();
            for source in &deleted.parameters {
                self.public_parameters.remove(source);
            }
            let obsolete: Vec<_> = self
                .parameters
                .keys()
                .filter(|key| sources.contains(key.4.as_str()))
                .cloned()
                .collect();
            for key in obsolete {
                self.parameters.remove(&key);
            }
        }
        if !deleted.ambiguous_parameters.is_empty() {
            let ambiguous: HashSet<(&str, &str)> = deleted
                .ambiguous_parameters
                .iter()
                .map(|(plugin, source)| (plugin.as_str(), source.as_str()))
                .collect();
            for (plugin, source) in &deleted.ambiguous_parameters {
                let remove_plugin =
                    if let Some(sources) = self.ambiguous_parameters.get_mut(plugin) {
                        sources.remove(source);
                        sources.is_empty()
                    } else {
                        false
                    };
                if remove_plugin {
                    self.ambiguous_parameters.remove(plugin);
                }
            }
            let obsolete: Vec<_> = self
                .parameters
                .keys()
                .filter(|key| ambiguous.contains(&(key.0.as_str(), key.4.as_str())))
                .cloned()
                .collect();
            for key in obsolete {
                self.parameters.remove(&key);
            }
        }
        self.browser_effect_names.clear();
        self.button_groups.clear();
    }

    /// Parameter lookup order: plug-in-specific ambiguity first, then the
    /// public vocabulary. If the ambiguous entry has no requested language,
    /// the public entry may still supply it. Legacy identity records are
    /// handled separately by their exact-key callers.
    fn parameter_text(&self, match_name: &str, source: &str, language: u32) -> Option<&str> {
        if let Some(sources) = self.ambiguous_parameters.get(match_name)
            && let Some(text) = sources.get(source).and_then(|entry| entry.for_language(language))
        {
            return Some(text);
        }
        self.public_parameters
            .get(source)
            .and_then(|entry| entry.for_language(language))
    }

    /// Parameter lookup with the same numeric-affix fallback used by the
    /// reference implementation. Exact matches always win. When the exact
    /// label is missing, a label consisting of space-separated decimal
    /// affixes around an English base name may use the base translation;
    /// the original affixes are reattached to the displayed result.
    ///
    /// Examples: "Float 774" uses "Float" and displays "浮点 774";
    /// "1 Point 2" uses "Point" and displays "1 点 2".
    /// Decimals ("Gamma 2.2") and attached product names ("S_WarpBubble2")
    /// are never decomposed. Names continue to use exact matching only.
    fn parameter_text_owned(
        &self,
        match_name: &str,
        source: &str,
        language: u32,
    ) -> Option<String> {
        if let Some(text) = self.parameter_text(match_name, source, language) {
            return Some(text.to_owned());
        }
        let (base, prefix, suffix) = numeric_variant_parts(source)?;
        let text = self.parameter_text(match_name, base, language)?;
        Some(compose_numeric_variant(text, prefix, suffix))
    }

    /// Builds the exact-display-name index used by the Effects & Presets
    /// plugin-row iterator. BAE's browser calls `tr(def.name)`, not
    /// `effect_name(match_name, def)`, so the browser's identity is the
    /// definition's canonical English source. When two definitions share a
    /// source but have different translations, no single raw-name answer is
    /// correct: omit that value for that language rather than mistranslate one
    /// of the rows. The match_name-keyed table remains authoritative for
    /// Effect Controls, which does have the identity.
    fn prepare_browser_effect_names(&mut self) {
        self.browser_effect_names.clear();
        let mut groups: HashMap<String, Vec<LocalizedText>> = HashMap::new();
        for (match_name, text) in &self.effects {
            if let Some(source) = self.effect_sources.get(match_name) {
                groups.entry(source.clone()).or_default().push(text.clone());
            }
        }
        for (source, texts) in groups {
            let zh = common_localized(&texts, true);
            let en = common_localized(&texts, false);
            if zh.is_some() || en.is_some() {
                self.browser_effect_names
                    .insert(source, LocalizedText { zh, en });
            }
        }
    }

    /// Builds per-effect lookup tables after all dictionaries have been
    /// merged. The parameter-label entry for the same `(match_name, param_id)`
    /// supplies the raw row label needed for a synthetic UI override.
    fn prepare_button_groups(&mut self) {
        self.button_groups.clear();
        let mut labels: HashMap<(String, u32), (String, LocalizedText)> = HashMap::new();
        for (key, text) in &self.parameters {
            if key.2 == "label" && key.3.is_none() {
                labels
                    .entry((key.0.clone(), key.1))
                    .or_insert_with(|| (key.4.clone(), text.clone()));
            }
        }
        let mut groups: HashMap<String, Vec<ButtonParamGroup>> = HashMap::new();
        for (key, text) in &self.parameters {
            if key.2 != "button_caption" || key.3.is_some() {
                continue;
            }
            let list = groups.entry(key.0.clone()).or_default();
            if let Some(group) = list.iter_mut().find(|group| group.param_id == key.1) {
                group.rules.push(ButtonRule {
                    source: key.4.clone(),
                    text: text.clone(),
                });
            } else {
                list.push(ButtonParamGroup {
                    param_id: key.1,
                    label_source: labels
                        .get(&(key.0.clone(), key.1))
                        .map(|(source, _)| source.clone()),
                    label_text: labels
                        .get(&(key.0.clone(), key.1))
                        .map(|(_, text)| text.clone()),
                    rules: vec![ButtonRule {
                        source: key.4.clone(),
                        text: text.clone(),
                    }],
                });
            }
        }
        for list in groups.values_mut() {
            list.sort_by_key(|group| group.param_id);
        }
        self.button_groups = groups;
    }
}

fn has_ascii_letter(text: &str) -> bool {
    text.bytes()
        .any(|byte| byte.is_ascii_alphabetic())
}

fn ascii_digits(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit())
}

/// Returns (base, numeric prefix, numeric suffix) only for whole,
/// space-separated decimal integer tokens. Mirrors CandidateFilter.h and the
/// reference MyHook numeric-variant rule so generated candidates and runtime
/// display agree on exactly which labels collapse.
fn numeric_variant_parts(input: &str) -> Option<(&str, Option<&str>, Option<&str>)> {
    let text = input.trim();
    let first_space = text.find(' ')?;
    let last_space = text.rfind(' ')?;
    let prefix = &text[..first_space];
    let numeric_prefix = ascii_digits(prefix);
    let suffix = &text[last_space + 1..];
    if numeric_prefix && ascii_digits(suffix) && last_space > first_space {
        let base = text[first_space + 1..last_space].trim();
        if has_ascii_letter(base) {
            return Some((base, Some(prefix), Some(suffix)));
        }
    }
    if ascii_digits(suffix) {
        let base = text[..last_space].trim();
        if has_ascii_letter(base) {
            return Some((base, None, Some(suffix)));
        }
    }
    if numeric_prefix {
        let base = text[first_space + 1..].trim();
        if has_ascii_letter(base) {
            return Some((base, Some(prefix), None));
        }
    }
    None
}

fn compose_numeric_variant(text: &str, prefix: Option<&str>, suffix: Option<&str>) -> String {
    match (prefix, suffix) {
        (Some(prefix), Some(suffix)) => format!("{prefix} {text} {suffix}"),
        (None, Some(suffix)) => format!("{text} {suffix}"),
        (Some(prefix), None) => format!("{prefix} {text}"),
        (None, None) => text.to_owned(),
    }
}

fn required_text(object: &serde_json::Map<String, serde_json::Value>, key: &str) -> Result<String, String> {
    let value = object
        .get(key)
        .and_then(serde_json::Value::as_str)
        .ok_or_else(|| format!("`{key}` must be a string"))?;
    if value.trim().is_empty() {
        return Err(format!("`{key}` must not be empty"));
    }
    Ok(value.to_owned())
}

fn optional_translation(
    object: &serde_json::Map<String, serde_json::Value>,
    key: &str,
    context: &str,
) -> Result<Option<String>, String> {
    match object.get(key) {
        None | Some(serde_json::Value::Null) => Ok(None),
        Some(serde_json::Value::String(value)) if !value.trim().is_empty() => {
            Ok(Some(value.clone()))
        }
        _ => Err(format!(
            "{context}: `{key}` must be a non-empty string when present"
        )),
    }
}

fn localized_text(
    object: &serde_json::Map<String, serde_json::Value>,
    context: &str,
) -> Result<LocalizedText, String> {
    let text = LocalizedText {
        zh: optional_translation(object, "zh", context)?,
        en: optional_translation(object, "en", context)?,
    };
    if text.zh.is_none() && text.en.is_none() {
        return Err(format!(
            "{context}: at least one of `zh` or `en` must be provided"
        ));
    }
    Ok(text)
}

fn parse_parameter_identities(
    dictionary: &mut Dictionary,
    entries: &[serde_json::Value],
    label: &str,
    field: &str,
) -> Result<(), String> {
    for (index, entry) in entries.iter().enumerate() {
        let entry = entry
            .as_object()
            .ok_or_else(|| format!("{label}: {field}[{index}] must be an object"))?;
        let fail = |e: String| format!("{label}: {field}[{index}]: {e}");
        let match_name = required_text(entry, "match_name").map_err(fail)?;
        let param_id = entry
            .get("param_id")
            .and_then(serde_json::Value::as_u64)
            .and_then(|id| u32::try_from(id).ok())
            .ok_or_else(|| fail("`param_id` must be an unsigned 32-bit integer".into()))?;
        let role = required_text(entry, "role").map_err(fail)?;
        let choice = match entry.get("choice") {
            None | Some(serde_json::Value::Null) => None,
            Some(value) => Some(
                value
                    .as_u64()
                    .and_then(|choice| u32::try_from(choice).ok())
                    .ok_or_else(|| {
                        fail("`choice` must be an unsigned 32-bit integer when present".into())
                    })?,
            ),
        };
        let source = required_text(entry, "source").map_err(fail)?;
        let context = format!(
            "{label}: {field}[{index}] (`{match_name}`, id {param_id}, role `{role}`, source `{source}`)"
        );
        let text = localized_text(entry, &context)?;
        let key = (match_name, param_id, role, choice, source);
        if dictionary.parameters.insert(key, text).is_some() {
            return Err(format!(
                "{label}: duplicate parameter identity at {field}[{index}]"
            ));
        }
    }
    Ok(())
}

fn parse_public_parameters(
    dictionary: &mut Dictionary,
    entries: &[serde_json::Value],
    label: &str,
) -> Result<(), String> {
    for (index, entry) in entries.iter().enumerate() {
        let entry = entry
            .as_object()
            .ok_or_else(|| format!("{label}: parameters[{index}] must be an object"))?;
        let source = required_text(entry, "source")
            .map_err(|e| format!("{label}: parameters[{index}]: {e}"))?;
        let context = format!("{label}: parameters[{index}] (`{source}`)");
        let text = localized_text(entry, &context)?;
        if dictionary.public_parameters.insert(source, text).is_some() {
            return Err(format!(
                "{label}: duplicate public parameter entry at parameters[{index}]"
            ));
        }
    }
    Ok(())
}

fn parse_ambiguous_parameters(
    dictionary: &mut Dictionary,
    entries: &[serde_json::Value],
    label: &str,
) -> Result<(), String> {
    for (index, entry) in entries.iter().enumerate() {
        let entry = entry
            .as_object()
            .ok_or_else(|| format!("{label}: ambiguous_parameters[{index}] must be an object"))?;
        let fail = |e: String| format!("{label}: ambiguous_parameters[{index}]: {e}");
        let plugin = required_text(entry, "plugin").map_err(fail)?;
        let source = required_text(entry, "source").map_err(fail)?;
        let context = format!(
            "{label}: ambiguous_parameters[{index}] (plugin `{plugin}`, source `{source}`)"
        );
        let text = localized_text(entry, &context)?;
        if dictionary
            .ambiguous_parameters
            .entry(plugin)
            .or_default()
            .insert(source, text)
            .is_some()
        {
            return Err(format!(
                "{label}: duplicate ambiguous parameter entry at ambiguous_parameters[{index}]"
            ));
        }
    }
    Ok(())
}

fn deletion_string(value: &serde_json::Value) -> Option<String> {
    let value = value.as_str()?;
    if value.trim().is_empty() {
        None
    } else {
        // Keys are exact: leading/trailing spaces may be part of a source.
        Some(value.to_owned())
    }
}

fn deletion_string_list(value: Option<&serde_json::Value>) -> Vec<String> {
    value
        .and_then(serde_json::Value::as_array)
        .map(|entries| entries.iter().filter_map(deletion_string).collect())
        .unwrap_or_default()
}

/// Reads only the persistent deletion mask from raw `user.json` text.
/// Parsing is independent from `parse_document`: an absent or malformed mask
/// must never reject otherwise valid user entries. Non-string/blank members,
/// malformed ambiguous records, and non-array fields are ignored individually;
/// a wrong field type skips only that field's deletions. Legacy schema v2 has
/// no deletion mask.
fn parse_deleted(text: &str) -> DeletedEntries {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let Ok(root) = serde_json::from_str::<serde_json::Value>(text) else {
        return DeletedEntries::default();
    };
    let Some(object) = root.as_object() else {
        return DeletedEntries::default();
    };
    if object
        .get("schema_version")
        .and_then(serde_json::Value::as_u64)
        != Some(3)
    {
        return DeletedEntries::default();
    }
    let Some(deleted) = object
        .get("deleted")
        .and_then(serde_json::Value::as_object)
    else {
        return DeletedEntries::default();
    };

    let mut ambiguous_parameters = Vec::new();
    if let Some(entries) = deleted
        .get("ambiguous_parameters")
        .and_then(serde_json::Value::as_array)
    {
        for entry in entries {
            let Some(entry) = entry.as_object() else {
                continue;
            };
            let Some(plugin) = entry.get("plugin").and_then(deletion_string) else {
                continue;
            };
            let Some(source) = entry.get("source").and_then(deletion_string) else {
                continue;
            };
            ambiguous_parameters.push((plugin, source));
        }
    }
    DeletedEntries {
        effects: deletion_string_list(deleted.get("effects")),
        categories: deletion_string_list(deleted.get("categories")),
        parameters: deletion_string_list(deleted.get("parameters")),
        ambiguous_parameters,
    }
}

fn parse_document(text: &str, label: &str, include_categories: bool) -> Result<Dictionary, String> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let root: serde_json::Value =
        serde_json::from_str(text).map_err(|e| format!("{label}: invalid JSON: {e}"))?;
    let object = root
        .as_object()
        .ok_or_else(|| format!("{label}: root must be an object"))?;
    match object.get("schema_version").and_then(serde_json::Value::as_u64) {
        Some(2) | Some(3) => {}
        _ => return Err(format!("{label}: schema_version must be 2 or 3")),
    }
    let version = object
        .get("schema_version")
        .and_then(serde_json::Value::as_u64)
        .unwrap_or(0);

    let mut dictionary = Dictionary::default();

    if let Some(value) = object.get("effects") {
        let entries = value
            .as_array()
            .ok_or_else(|| format!("{label}: `effects` must be an array"))?;
        for (index, entry) in entries.iter().enumerate() {
            let entry = entry
                .as_object()
                .ok_or_else(|| format!("{label}: effects[{index}] must be an object"))?;
            let match_name = required_text(entry, "match_name")
                .map_err(|e| format!("{label}: effects[{index}]: {e}"))?;
            let source = required_text(entry, "source")
                .map_err(|e| format!("{label}: effects[{index}]: {e}"))?;
            let context = format!("{label}: effects[{index}] (`{match_name}`, `{source}`)");
            let text = localized_text(entry, &context)?;
            if dictionary.effects.contains_key(&match_name) {
                return Err(format!("{label}: duplicate effect entry at effects[{index}]"));
            }
            dictionary.effect_sources.insert(match_name.clone(), source);
            dictionary.effects.insert(match_name, text);
        }
    }

    if include_categories && let Some(value) = object.get("categories") {
        let entries = value
            .as_array()
            .ok_or_else(|| format!("{label}: `categories` must be an array"))?;
        for (index, entry) in entries.iter().enumerate() {
            let entry = entry
                .as_object()
                .ok_or_else(|| format!("{label}: categories[{index}] must be an object"))?;
            let source = required_text(entry, "source")
                .map_err(|e| format!("{label}: categories[{index}]: {e}"))?;
            let context = format!("{label}: categories[{index}] (`{source}`)");
            let text = localized_text(entry, &context)?;
            if dictionary.categories.insert(source, text).is_some() {
                return Err(format!(
                    "{label}: duplicate category entry at categories[{index}]"
                ));
            }
        }
    }

    if let Some(value) = object.get("parameter_identities") {
        let entries = value
            .as_array()
            .ok_or_else(|| format!("{label}: `parameter_identities` must be an array"))?;
        parse_parameter_identities(
            &mut dictionary,
            entries,
            label,
            "parameter_identities",
        )?;
    }

    if version == 2 {
        // Older user/control files stored the full identity in `parameters`.
        if let Some(value) = object.get("parameters") {
            let entries = value
                .as_array()
                .ok_or_else(|| format!("{label}: `parameters` must be an array"))?;
            parse_parameter_identities(&mut dictionary, entries, label, "parameters")?;
        }
    } else {
        if let Some(value) = object.get("parameters") {
            let entries = value
                .as_array()
                .ok_or_else(|| format!("{label}: `parameters` must be an array"))?;
            parse_public_parameters(&mut dictionary, entries, label)?;
        }
        if let Some(value) = object.get("ambiguous_parameters") {
            let entries = value
                .as_array()
                .ok_or_else(|| format!("{label}: `ambiguous_parameters` must be an array"))?;
            parse_ambiguous_parameters(&mut dictionary, entries, label)?;
        }
    }

    Ok(dictionary)
}

/// Applies the deletion mask and then merges the ordinary entries of one
/// `user.json`. Keeping these two steps together guarantees that the mask is
/// applied after built-in/legacy layers but before same-file overrides. The
/// separate `controls.json` layer has no deletion mask and merges normally.
fn merge_user_document(
    dictionary: &mut Dictionary,
    text: &str,
    label: &str,
    include_categories: bool,
) {
    dictionary.apply_deleted(&parse_deleted(text));
    if let Ok(document) = parse_document(text, label, include_categories) {
        dictionary.merge(document);
    }
}

/// Must agree with the CEP panel and bridge helper:
/// portable BAE (BAE_HOME set) -> `<BAE_HOME>/data/BAELocalizer`
/// otherwise -> `%APPDATA%/BAELocalizer`.
fn data_directory() -> Option<PathBuf> {
    if let Some(home) = std::env::var_os("BAE_HOME")
        && !home.is_empty()
    {
        return Some(PathBuf::from(home).join("data").join("BAELocalizer"));
    }
    let appdata = std::env::var_os("APPDATA")?;
    Some(PathBuf::from(appdata).join("BAELocalizer"))
}

/// Automatic capture is opt-in through a marker the editor owns. When it is
/// active, only raw strings that no dictionary layer translated are appended
/// to a small JSONL log. The Hook never rewrites a dictionary.
fn record_capture(kind: &str, plugin: &str, source: &str) {
    let source = source.trim();
    if source.is_empty() || source.len() > 512 {
        return;
    }
    let Some(dir) = data_directory() else {
        return;
    };
    if !dir.join("capture.enabled").is_file() {
        return;
    }
    let path = dir.join("capture.jsonl");
    let seen = CAPTURE_SEEN.get_or_init(|| Mutex::new(HashSet::new()));
    let mut seen = seen
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if !path.exists() {
        // Clearing the log from the editor starts a fresh capture set.
        seen.clear();
    }
    let key = (kind.to_owned(), plugin.to_owned(), source.to_owned());
    if !seen.insert(key) {
        return;
    }
    let mut record = serde_json::json!({
        "kind": kind,
        "plugin": plugin,
        "source": source,
    });
    if let Some(effect) = capture_plugin_effect(plugin)
        && let Some(object) = record.as_object_mut()
    {
        if !effect.name.is_empty() {
            object.insert("effect_name".to_owned(), effect.name.into());
        }
        if !effect.category.is_empty() {
            object.insert("category".to_owned(), effect.category.into());
        }
        if !effect.plugin_id.is_empty() {
            object.insert("plugin_id".to_owned(), effect.plugin_id.into());
        }
    }
    let Ok(line) = serde_json::to_string(&record) else {
        return;
    };
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(file, "{line}");
    }
}

/// BAE's own UI vocabulary (which the host already localizes) must not be
/// collected as if it were a missing plug-in term. Capture therefore accepts
/// either an effect from the bundled plug-in catalog, or a plug-in-owned
/// effect (`EffectDef.plugin`) observed in this BAE process. The latter lets
/// a newly dragged-in effect be discovered without adding it to a dictionary
/// first, and without ever collecting built-in BAE/After Effects labels.
fn capture_plugin_missing(dictionary: &Dictionary, kind: &str, plugin: &str, source: &str) {
    if dictionary.effects.contains_key(plugin) || is_runtime_plugin_effect(plugin) {
        record_capture(kind, plugin, source);
    }
}

fn load_dictionary() -> Dictionary {
    let mut dictionary = parse_document(BUILTIN_JSON, "builtin", true).unwrap_or_default();
    if let Ok(controls) = parse_document(BUILTIN_CONTROLS_JSON, "builtin-controls", false) {
        dictionary.merge(controls);
    }
    if let Some(dir) = data_directory() {
        // Invalid user overrides are ignored as a whole. The built-in packs
        // remain usable, and a partial/in-progress write can never be applied.
        // `controls.json` is the forward-compatible user layer for future
        // editor support; `user.json` continues to belong to the unchanged UI.
        // `categories.json` is the user layer of the name dictionary's group
        // branch; it is separate so the current editor cannot overwrite it.
        if let Ok(text) = std::fs::read_to_string(dir.join("categories.json"))
            && let Ok(document) = parse_document(&text, "user-categories", true)
        {
            dictionary.merge(document);
        }
        // The persistent deletion mask belongs only to user.json. It removes
        // built-in/legacy keys before the same file's ordinary overrides and
        // the controls.json layer are merged, so those layers can restore it.
        if let Ok(text) = std::fs::read_to_string(dir.join("user.json")) {
            merge_user_document(&mut dictionary, &text, "user", true);
        }
        if let Ok(text) = std::fs::read_to_string(dir.join("controls.json"))
            && let Ok(document) = parse_document(&text, "user-controls", false)
        {
            dictionary.merge(document);
        }
    }
    dictionary.prepare_button_groups();
    dictionary.prepare_browser_effect_names();
    dictionary
}

fn current_dictionary() -> Arc<Dictionary> {
    let cell = DICTIONARY.get_or_init(|| RwLock::new(Arc::new(Dictionary::default())));
    loop {
        let observed = state_u32(36);
        let guard = cell.read().unwrap_or_else(|poisoned| poisoned.into_inner());
        if observed == DICTIONARY_GENERATION.load(Ordering::Acquire) {
            return Arc::clone(&guard);
        }
        drop(guard);

        let _reload = DICTIONARY_RELOAD
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let observed = state_u32(36);
        if observed == DICTIONARY_GENERATION.load(Ordering::Acquire) {
            continue;
        }
        let loaded = Arc::new(load_dictionary());
        *cell.write().unwrap_or_else(|poisoned| poisoned.into_inner()) = loaded;
        DICTIONARY_GENERATION.store(observed, Ordering::Release);
    }
}

unsafe fn hook_effect_name(match_name: &str, def: Option<&EffectDef>) -> String {
    bump_counter(24);
    let pointer = ORIG_EFFECT_NAME.load(Ordering::Acquire);
    if pointer.is_null() {
        return match_name.to_owned();
    }
    let original: EffectNameFn = unsafe { std::mem::transmute(pointer) };
    let raw = unsafe { original(match_name, def) };
    if let Some(definition) = def {
        remember_plugin_effect(definition);
    }
    let language = target_language();
    if names_enabled() && language != LANGUAGE_RAW {
        let dictionary = current_dictionary();
        if let Some(entry) = dictionary.effects.get(match_name)
            && let Some(text) = entry.for_language(language)
        {
                bump_counter(32);
                return text.to_owned();
        }
        let source = def.map_or(raw.as_str(), |definition| definition.name.as_str());
        capture_plugin_missing(&dictionary, "name", match_name, source);
    }
    raw
}

unsafe fn hook_param_label(match_name: &str, param: &EffectParamDef) -> String {
    bump_counter(28);
    let pointer = ORIG_PARAM_LABEL.load(Ordering::Acquire);
    if pointer.is_null() {
        return param.name.clone();
    }
    let original: ParamLabelFn = unsafe { std::mem::transmute(pointer) };
    let raw = unsafe { original(match_name, param) };
    let language = target_language();
    if params_enabled() && language != LANGUAGE_RAW {
        let dictionary = current_dictionary();
        if let Some(text) = dictionary.parameter_text_owned(match_name, &param.name, language) {
            bump_counter(32);
            return text;
        }
        if let Some(entry) = dictionary.parameters.get(&(
            match_name.to_owned(),
            param.id,
            "label".to_owned(),
            None,
            param.name.clone(),
        )) && let Some(text) = entry.for_language(language)
        {
                bump_counter(32);
                return text.to_owned();
        }
        capture_plugin_missing(&dictionary, "param", match_name, &param.name);
    }
    raw
}

unsafe fn hook_popup_items(
    stage: &Stage,
    effect: &PrimPath,
    match_name: &str,
    param: &EffectParamDef,
) -> Vec<String> {
    bump_counter(76);
    let pointer = ORIG_POPUP_ITEMS.load(Ordering::Acquire);
    if pointer.is_null() {
        return Vec::new();
    }
    let original: PopupItemsFn = unsafe { std::mem::transmute(pointer) };
    let mut items = unsafe { original(stage, effect, match_name, param) };
    let language = target_language();
    if !params_enabled() || language == LANGUAGE_RAW {
        return items;
    }
    let ParamKind::Popup { options } = &param.kind else {
        return items;
    };
    // OCIO and Dropdown Control may synthesize a list not represented by
    // `param.kind`; without an aligned raw list the override cannot be keyed
    // safely, so leave the host-rendered entries untouched.
    if options.len() != items.len() {
        return items;
    }
    let dictionary = current_dictionary();
    for (index, item) in items.iter_mut().enumerate() {
        let raw = &options[index];
        let translated = dictionary
            .parameter_text_owned(match_name, raw, language);
        let exact = (
            match_name.to_owned(),
            param.id,
            "choice".to_owned(),
            Some((index + 1) as u32),
            raw.clone(),
        );
        let fallback = (
            match_name.to_owned(),
            param.id,
            "choice".to_owned(),
            None,
            raw.clone(),
        );
        if let Some(text) = translated.or_else(|| {
            dictionary
                .parameters
                .get(&exact)
                .or_else(|| dictionary.parameters.get(&fallback))
                .and_then(|entry| entry.for_language(language))
                .map(str::to_owned)
        }) {
            *item = text.to_owned();
            bump_counter(80);
        } else {
            capture_plugin_missing(&dictionary, "choice", match_name, raw);
        }
    }
    items
}

/// Remembers the effect whose plug-in registered for the immediately following
/// `instance_controls` call. The return value is forwarded bit-for-bit
/// (`Option<Arc<AexEffect>>` is a nullable thin pointer) and never cloned or
/// dropped here.
unsafe fn hook_registered(def: &EffectDef) -> *mut c_void {
    let pointer = ORIG_REGISTERED.load(Ordering::Acquire);
    remember_plugin_effect(def);
    let result = if pointer.is_null() {
        std::ptr::null_mut()
    } else {
        let original: RegisteredFn = unsafe { std::mem::transmute(pointer) };
        unsafe { original(def) }
    };
    if params_enabled() && target_language() != LANGUAGE_RAW {
        BUTTON_SCOPE.with(|slot| {
            *slot.borrow_mut() = Some(def.match_name.clone());
        });
    } else {
        BUTTON_SCOPE.with(|slot| {
            slot.borrow_mut().take();
        });
    }
    result
}

/// UI-only button caption override. BAE's AEX `button()` and `beside_box()`
/// accessors are inlined into `params` by LTO, so no standalone accessor can
/// be hooked. The UI's per-instance `ParamUi` cache is a stable standalone
/// function and already carries a button caption override field. We clone that
/// cache response and set captions only for entries whose identity matches the
/// current effect; the project's stored AEX UI state and plug-in replies are
/// never modified.
unsafe fn hook_instance_controls(
    stage: &Stage,
    effect: &PrimPath,
) -> Option<Rc<ParamControls>> {
    let pointer = ORIG_INSTANCE_CONTROLS.load(Ordering::Acquire);
    let existing = if pointer.is_null() {
        None
    } else {
        let original: InstanceControlsFn = unsafe { std::mem::transmute(pointer) };
        unsafe { original(stage, effect) }
    };
    let scope = BUTTON_SCOPE.with(|slot| slot.borrow_mut().take());
    bump_counter(84);
    let language = target_language();
    if !params_enabled() || language == LANGUAGE_RAW {
        return existing;
    }
    let Some(match_name) = scope else {
        return existing;
    };
    let dictionary = current_dictionary();
    let mut map = existing
        .as_ref()
        .map(|controls| (**controls).clone())
        .unwrap_or_default();
    let mut changed = false;
    let plugin_known =
        dictionary.effects.contains_key(&match_name) || is_runtime_plugin_effect(&match_name);
    let mut translated_captions: HashSet<u32> = HashSet::new();

    // The common/ambiguous vocabulary applies to every UI control name and
    // button caption, not only to the old context-keyed button list. Hidden
    // and disabled flags are never changed here.
    for (param_id, control) in map.iter_mut() {
        if !control.name.trim().is_empty() {
            if let Some(text) = dictionary.parameter_text_owned(&match_name, &control.name, language) {
                if control.name != text {
                    control.name = text;
                    changed = true;
                }
            } else if plugin_known {
                record_capture("param", &match_name, &control.name);
            }
        }
        if let Some(caption) = control.caption.as_deref() {
            if let Some(text) = dictionary.parameter_text_owned(&match_name, caption, language) {
                if caption != text {
                    control.caption = Some(text);
                    changed = true;
                }
                translated_captions.insert(*param_id);
            } else if plugin_known {
                record_capture("button", &match_name, caption);
            }
        }
    }

    let caption_from_group = |group: &ButtonParamGroup| -> Option<String> {
        let rule = group
            .rules
            .iter()
            .find(|rule| group.label_source.as_deref() == Some(rule.source.as_str()))
            .or_else(|| group.rules.first());
        rule.and_then(|rule| {
            dictionary
                .parameter_text_owned(&match_name, &rule.source, language)
                .or_else(|| rule.text.for_language(language).map(str::to_owned))
        })
    };

    if let Some(groups) = dictionary.button_groups.get(&match_name) {
        for group in groups {
            if let Some(control) = map.get_mut(&group.param_id) {
                if !translated_captions.contains(&group.param_id) {
                    if let Some(raw_caption) = control.caption.as_deref() {
                        if let Some(rule) = group.rules.iter().find(|rule| rule.source == raw_caption)
                            && let Some(text) = rule.text.for_language(language)
                        {
                            control.caption = Some(text.to_owned());
                            changed = true;
                        }
                    } else if let Some(text) = caption_from_group(group) {
                        control.caption = Some(text);
                        changed = true;
                    }
                }
            } else {
                let label = group
                    .label_source
                    .as_deref()
                    .and_then(|source| {
                        dictionary
                            .parameter_text_owned(&match_name, source, language)
                    })
                    .or_else(|| group.row_label(language).map(str::to_owned));
                if let (Some(label), Some(caption)) = (label, caption_from_group(group)) {
                    map.insert(
                        group.param_id,
                        ParamUi {
                            name: label,
                            disabled: false,
                            hidden: false,
                            choices: None,
                            caption: Some(caption),
                        },
                    );
                    changed = true;
                }
            }
        }
    }
    if changed {
        bump_counter(88);
        Some(Rc::new(map))
    } else {
        existing
    }
}

/// A translation returned through `bae_ui::i18n::tr` must stay alive after the
/// current dictionary generation is replaced. Cache one leaked copy per
/// role/language/source and generation; old copies are intentionally kept
/// because rendered text may still borrow them.
#[derive(Clone, Copy)]
struct CachedBrowserText {
    generation: u32,
    text: &'static str,
}

// Four slots: (effect, category) x (Chinese, English). Each map is keyed by
// the exact display source, so a lookup does not allocate on a hit.
static BROWSER_TEXT_CACHE: OnceLock<[Mutex<HashMap<String, CachedBrowserText>>; 4]> =
    OnceLock::new();

fn browser_cache_slot(role: u8, language: u32) -> usize {
    let language_index = if language == LANGUAGE_EN { 1 } else { 0 };
    role as usize * 2 + language_index
}

fn cached_browser_text(
    role: u8,
    language: u32,
    raw: &str,
    translation: &str,
    generation: u32,
) -> &'static str {
    let cache = BROWSER_TEXT_CACHE
        .get_or_init(|| std::array::from_fn(|_| Mutex::new(HashMap::new())));
    let mut map = cache[browser_cache_slot(role, language)]
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(entry) = map.get(raw)
        && entry.generation == generation
    {
        return entry.text;
    }

    // A few plug-in names intentionally carry leading whitespace for layout
    // (for example " BCC+Blur"). Keep that shape while translating the words.
    let leading_len = raw.len() - raw.trim_start().len();
    let mut text = String::with_capacity(leading_len + translation.len());
    if leading_len > 0 {
        text.push_str(&raw[..leading_len]);
        text.push_str(translation.trim_start());
    } else {
        text.push_str(translation);
    }
    let leaked: &'static str = Box::leak(text.into_boxed_str());
    map.insert(
        raw.to_owned(),
        CachedBrowserText {
            generation,
            text: leaked,
        },
    );
    leaked
}

#[derive(Clone, Copy)]
struct TimelineRefreshState {
    generation: u32,
    phase: u32,
}

/// These are not layer paths or group ids. `TimelinePanel::toggle` only adds or
/// removes the string in the panel's expanded-row set; two alternating values
/// therefore make that set differ from every cached snapshot without opening
/// or closing any real row. The set is UI state and is not saved by the panel.
const TIMELINE_REFRESH_IDS: [&str; 2] = [
    "bae-localizer#timeline-refresh-A",
    "bae-localizer#timeline-refresh-B",
];

static TIMELINE_REFRESH: OnceLock<Mutex<HashMap<usize, TimelineRefreshState>>> = OnceLock::new();

/// Returns the next reserved id when the dictionary generation changed.
/// Alternating the two ids keeps every such change visible to the timeline's
/// cached-set comparison (an insert, another insert, a removal, a removal...).
fn timeline_refresh_toggle(
    state: &mut TimelineRefreshState,
    observed: u32,
) -> Option<&'static str> {
    if state.generation == observed {
        return None;
    }
    state.generation = observed;
    state.phase = state.phase.wrapping_add(1);
    Some(TIMELINE_REFRESH_IDS[(state.phase & 1) as usize])
}

/// BAE caches TimelinePanel rows together with their localized text. The cache
/// is keyed by project/session state, not by this panel's switches, so without
/// this hook the timeline keeps the old language until rows happen to be
/// rebuilt. Before the timeline's next frame, toggle one reserved id in its
/// private expanded set; `RowsCache` then rebuilds with the current dictionary.
/// Up to 0.2.11 that is `TimelinePanel::toggle`. 0.2.12 inlined it, so the
/// fallback uses `TimelinePanel::open_all` with the pseudo-root path and
/// explicitly closes the other reserved id / opens the selected one.
unsafe fn hook_timeline_ui(panel: *mut c_void, ui: *mut c_void, cx: *mut c_void) {
    let pointer = ORIG_TIMELINE_UI.load(Ordering::Acquire);
    if pointer.is_null() {
        return;
    }
    if TIMELINE_REFRESH_READY.load(Ordering::Acquire) && !panel.is_null() {
        let observed = state_u32(36);
        let refresh = {
            let mut states = TIMELINE_REFRESH
                .get_or_init(|| Mutex::new(HashMap::new()))
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let key = panel as usize;
            if let Some(state) = states.get_mut(&key) {
                timeline_refresh_toggle(state, observed)
            } else {
                // A timeline opened before this DLL was first driven can hold
                // rows built from BAE's raw labels. Force one rebuild on the
                // first hook frame for that panel as well as on later changes.
                let mut state = TimelineRefreshState {
                    generation: observed.wrapping_sub(1),
                    phase: 0,
                };
                let id = timeline_refresh_toggle(&mut state, observed);
                states.insert(key, state);
                id
            }
        };
        if let Some(id) = refresh {
            let toggle_addr = TIMELINE_TOGGLE.load(Ordering::Acquire);
            if !toggle_addr.is_null() {
                let toggle: TimelineToggleFn = unsafe { std::mem::transmute(toggle_addr) };
                unsafe { toggle(panel, id) };
                bump_counter(120);
            } else {
                let open_all_addr = TIMELINE_OPEN_ALL.load(Ordering::Acquire);
                if !open_all_addr.is_null() && !cx.is_null() {
                    let stage = unsafe {
                        *cx.cast::<u8>()
                            .add(TIMELINE_PANEL_CONTEXT_STAGE_OFFSET)
                            .cast::<*const c_void>()
                    };
                    if !stage.is_null() {
                        let other = if id == TIMELINE_REFRESH_IDS[0] {
                            TIMELINE_REFRESH_IDS[1]
                        } else {
                            TIMELINE_REFRESH_IDS[0]
                        };
                        let layer = PrimPath::root();
                        let open_all: TimelineOpenAllFn =
                            unsafe { std::mem::transmute(open_all_addr) };
                        unsafe {
                            open_all(panel, stage, &layer, other, false);
                            open_all(panel, stage, &layer, id, true);
                        }
                        bump_counter(120);
                    }
                }
            }
        }
    }
    let original: TimelineUiFn = unsafe { std::mem::transmute(pointer) };
    unsafe { original(panel, ui, cx) };
}

fn bytes_contain(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|window| window == needle)
}

/// Extract the native-TLS index location and TLS-block offset used by BAE
/// 0.2.13's `listed()` cache. The loaded TLS index and the fixed instruction
/// sequence are both validated before any cache memory is touched.
fn browser_listed_cache_layout(addr: *const u8) -> Option<ListedCacheLayout> {
    const TLS_ACCESS: [u8; 9] = [0x65, 0x48, 0x8b, 0x0c, 0x25, 0x58, 0x00, 0x00, 0x00];
    let bytes = unsafe { std::slice::from_raw_parts(addr, 0x120) };
    let tls_pos = bytes.windows(TLS_ACCESS.len()).position(|w| w == TLS_ACCESS)?;
    let load = tls_pos.checked_sub(6)?;
    if bytes.get(load..load + 2)? != [0x8b, 0x05] {
        return None;
    }
    if bytes.get(tls_pos + 9..tls_pos + 13)? != [0x48, 0x8b, 0x04, 0xc1] {
        return None;
    }
    if bytes.get(tls_pos + 13..tls_pos + 16)? != [0x4c, 0x8d, 0xa0] {
        return None;
    }
    let displacement = i32::from_le_bytes(bytes.get(load + 2..load + 6)?.try_into().ok()?);
    let cell_offset =
        u32::from_le_bytes(bytes.get(tls_pos + 16..tls_pos + 20)?.try_into().ok()?) as usize;
    if cell_offset == 0 || cell_offset >= 0x100_000 {
        return None;
    }
    if !bytes_contain(bytes, &[0x49, 0x8d, 0x54, 0x24, 0x08])
        || !bytes_contain(bytes, &[0x41, 0x8a, 0x44, 0x24, 0x28, 0x3c, 0x02])
    {
        return None;
    }
    let next = (addr as usize).checked_add(tls_pos)?;
    let tls_index_address = next.checked_add_signed(displacement as isize)?;
    Some(ListedCacheLayout {
        tls_index_address,
        cell_offset,
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ListedCacheInvalidation {
    NotFound,
    Invalidated,
    Busy,
    Unavailable,
}

/// Reads the current thread's native-TLS module block. BAE's compiled
/// `thread_local!` cell uses `_tls_index` against `gs:[0x58]`, which is not the
/// TlsAlloc slot namespace used by `TlsGetValue`.
unsafe fn native_tls_block(index: u32) -> *mut u8 {
    if index >= 0x10000 {
        return std::ptr::null_mut();
    }
    let array: *const *mut u8;
    unsafe {
        std::arch::asm!(
            "mov {}, gs:[0x58]",
            out(reg) array,
            options(nostack, readonly, preserves_flags)
        );
    }
    if array.is_null() {
        return std::ptr::null_mut();
    }
    unsafe { *array.add(index as usize) }
}

/// Marks only the current thread's cached effect rows as stale by writing
/// `Lang` sentinel 2. BAE's own `listed()` then rebuilds under the unchanged
/// host language, so no language frame or scroll position is disturbed.
unsafe fn invalidate_browser_listed_cache() -> ListedCacheInvalidation {
    let Some(layout) = LISTED_CACHE_LAYOUT.get() else {
        return ListedCacheInvalidation::Unavailable;
    };
    let tls_index = unsafe { std::ptr::read_volatile(layout.tls_index_address as *const u32) };
    let block = unsafe { native_tls_block(tls_index) };
    if block.is_null() {
        return ListedCacheInvalidation::Unavailable;
    }
    let cell = unsafe { block.cast::<u8>().add(layout.cell_offset) };
    let rows = unsafe { std::ptr::read_volatile(cell.add(8).cast::<usize>()) };
    if rows == 0 {
        return ListedCacheInvalidation::NotFound;
    }
    let borrow = unsafe { std::ptr::read_volatile(cell.cast::<isize>()) };
    if borrow != 0 {
        return ListedCacheInvalidation::Busy;
    }
    unsafe { std::ptr::write_volatile(cell.add(0x28), 2) };
    ListedCacheInvalidation::Invalidated
}

/// 0.2.13 browser list entry. Its thread-local cache survives dictionary flag
/// changes because BAE's own registry generation and host language do not
/// change. Invalidate that cache only when the extension's generation or name
/// flag changes, then let the original function rebuild under host language.
unsafe fn hook_browser_listed(resources: *mut c_void) -> (*mut c_void, usize) {
    let pointer = ORIG_BROWSER_LISTED.load(Ordering::Acquire);
    if pointer.is_null() {
        return (std::ptr::null_mut(), 0);
    }
    let original: BrowserListedFn = unsafe { std::mem::transmute(pointer) };
    let names = names_enabled();
    let was_names = LAST_LISTED_NAMES_ENABLED.swap(names, Ordering::AcqRel);
    let generation = state_u32(36);
    let seen = LISTED_CACHE_SEEN.load(Ordering::Acquire);
    let generation_changed =
        seen && LAST_LISTED_GENERATION.load(Ordering::Acquire) != generation;
    let names_changed = seen && names != was_names;
    let refresh = (names || was_names) && (!seen || generation_changed || names_changed);
    let mut retry = false;
    if refresh {
        match unsafe { invalidate_browser_listed_cache() } {
            ListedCacheInvalidation::Invalidated => bump_counter(128),
            ListedCacheInvalidation::NotFound => {}
            ListedCacheInvalidation::Busy | ListedCacheInvalidation::Unavailable => retry = true,
        }
    }
    let rows = unsafe { original(resources) };
    LISTED_CACHE_SEEN.store(true, Ordering::Release);
    LAST_LISTED_GENERATION.store(
        if retry {
            generation.wrapping_sub(1)
        } else {
            generation
        },
        Ordering::Release,
    );
    rows
}

/// Enters the Effects & Presets panel scope. All category-name lookups are
/// limited to this scope; no other panel's `tr` calls can match them.
unsafe fn hook_browser_ui(panel: *mut c_void, ui: *mut c_void, cx: *mut c_void) {
    let pointer = ORIG_BROWSER_UI.load(Ordering::Acquire);
    if pointer.is_null() {
        return;
    }
    let original: BrowserUiFn = unsafe { std::mem::transmute(pointer) };
    let previous = IN_EFFECTS_BROWSER.with(|flag| flag.replace(true));
    unsafe { original(panel, ui, cx) };
    IN_EFFECTS_BROWSER.with(|flag| flag.set(previous));
}

/// Marks the plug-in registry iterator. BAE calls `tr(def.name)` inside this
/// iterator. Only here may the match_name-derived effect-name index run.
unsafe fn hook_browser_rows(sret: *mut c_void, this: *mut c_void) {
    let pointer = ORIG_BROWSER_ROWS.load(Ordering::Acquire);
    if pointer.is_null() {
        return;
    }
    bump_counter(124);
    let original: BrowserRowsFn = unsafe { std::mem::transmute(pointer) };
    let previous = IN_PLUGIN_EFFECT_ROW.with(|flag| flag.replace(true));
    unsafe { original(sret, this) };
    IN_PLUGIN_EFFECT_ROW.with(|flag| flag.set(previous));
}

/// The browser calls this wrapper for effect rows and category headers.
/// Always call the original first so BAE's shell strings are registered, then
/// apply a name only for the scoped role and target language.
unsafe fn hook_ui_tr(en: &str) -> &str {
    let pointer = ORIG_UI_TR.load(Ordering::Acquire);
    let host = if pointer.is_null() {
        en
    } else {
        let original: UiTrFn = unsafe { std::mem::transmute(pointer) };
        unsafe { original(en) }
    };
    if !BROWSER_NAMES_READY.load(Ordering::Acquire)
        || !IN_EFFECTS_BROWSER.with(|flag| flag.get())
        || !names_enabled()
    {
        return host;
    }
    let language = target_language();
    if language != LANGUAGE_ZH && language != LANGUAGE_EN {
        return host;
    }
    bump_counter(104);
    let dictionary = current_dictionary();
    let in_plugin_row = IN_PLUGIN_EFFECT_ROW.with(|flag| flag.get());
    let effect_text = dictionary.browser_effect_names.get(en);
    let category_text = dictionary.categories.get(en);
    let (role, translated) = if in_plugin_row {
        if effect_text.is_some() {
            (0u8, effect_text)
        } else {
            (1u8, category_text)
        }
    } else if category_text.is_some() {
        (1u8, category_text)
    } else {
        // BAE 0.2.13 may build cached rows outside the iterator marker or
        // before this Hook is injected. Fall back to the raw display-name
        // index so those rows still translate when the Hook is present.
        (0u8, effect_text)
    };
    let Some(text) = translated.and_then(|entry| entry.for_language(language)) else {
        return host;
    };
    bump_counter(108);
    let generation = DICTIONARY_GENERATION.load(Ordering::Acquire);
    cached_browser_text(role, language, en, text, generation)
}

/// Entry point called by the bridge helper after the DLL has been loaded into
/// BAE. The helper creates `Local\BaeLabelResearchState.<pid>` first.
#[unsafe(no_mangle)]
pub extern "system" fn bae_label_hook_start() {
    if STARTED.swap(true, Ordering::SeqCst) {
        return;
    }

    let pid = unsafe { GetCurrentProcessId() };
    let name: Vec<u16> = format!(r"Local\BaeLabelResearchState.{pid}")
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    // The mapping must be writable: counters live there. Using read-only access
    // here previously caused an access violation in the research prototype.
    let mapping = unsafe { OpenFileMappingW(0x000F_001F, 0, name.as_ptr()) };
    let mut state_ptr = std::ptr::null_mut();
    if !mapping.is_null() {
        state_ptr = unsafe { MapViewOfFile(mapping, 0x000F_001F, 0, 0, 4096) }.cast::<u8>();
    }
    STATE_BASE.store(state_ptr, Ordering::Release);

    let base = unsafe { GetModuleHandleW(std::ptr::null()) } as usize;
    let resolution = unsafe { resolve::resolve(base as *const u8) };
    let effect_addr = resolution
        .effect_name
        .map(|rva| (base + rva) as *mut c_void);
    let param_addr = resolution
        .param_label
        .map(|rva| (base + rva) as *mut c_void);
    let popup_addr = resolution
        .popup_items
        .map(|rva| (base + rva) as *mut c_void);
    let registered_addr = resolution
        .registered
        .map(|rva| (base + rva) as *mut c_void);
    let instance_addr = resolution
        .instance_controls
        .map(|rva| (base + rva) as *mut c_void);
    let browser_ui_addr = resolution
        .browser_ui
        .map(|rva| (base + rva) as *mut c_void);
    let browser_rows_addr = resolution
        .browser_rows
        .map(|rva| (base + rva) as *mut c_void);
    let browser_listed_addr = resolution
        .browser_listed
        .map(|rva| (base + rva) as *mut c_void);
    let ui_tr_addr = resolution.ui_tr.map(|rva| (base + rva) as *mut c_void);
    let timeline_ui_addr = resolution
        .timeline_ui
        .map(|rva| (base + rva) as *mut c_void);
    let timeline_toggle_addr = resolution
        .timeline_toggle
        .map(|rva| (base + rva) as *mut c_void);
    let timeline_open_all_addr = resolution
        .timeline_open_all
        .map(|rva| (base + rva) as *mut c_void);
    let init = unsafe { MH_Initialize() };
    let mut capabilities = 0u32;
    let mut errors = resolution.errors;
    let mut registered_ok = false;
    let mut instance_ok = false;
    let mut browser_ui_ok = false;
    let mut browser_rows_ok = false;
    let mut ui_tr_ok = false;
    if init != 0 {
        errors |= RESOLVE_HOOK_INIT_FAILED;
    } else {
        if let Some(effect_addr) = effect_addr {
            let created = unsafe {
                MH_CreateHook(
                    effect_addr,
                    hook_effect_name as *const () as *mut c_void,
                    ORIG_EFFECT_NAME.as_ptr(),
                )
            };
            let enabled = if created == 0 {
                unsafe { MH_EnableHook(effect_addr) }
            } else {
                -1
            };
            if created == 0 && enabled == 0 {
                capabilities |= resolve::CAP_EFFECT_NAME;
            } else {
                errors |= RESOLVE_EFFECT_HOOK_FAILED;
            }
        }
        if let Some(param_addr) = param_addr {
            let created = unsafe {
                MH_CreateHook(
                    param_addr,
                    hook_param_label as *const () as *mut c_void,
                    ORIG_PARAM_LABEL.as_ptr(),
                )
            };
            let enabled = if created == 0 {
                unsafe { MH_EnableHook(param_addr) }
            } else {
                -1
            };
            if created == 0 && enabled == 0 {
                capabilities |= resolve::CAP_PARAM_LABEL;
            } else {
                errors |= RESOLVE_PARAM_HOOK_FAILED;
            }
        }
        if let Some(popup_addr) = popup_addr {
            let created = unsafe {
                MH_CreateHook(
                    popup_addr,
                    hook_popup_items as *const () as *mut c_void,
                    ORIG_POPUP_ITEMS.as_ptr(),
                )
            };
            let enabled = if created == 0 {
                unsafe { MH_EnableHook(popup_addr) }
            } else {
                -1
            };
            if created == 0 && enabled == 0 {
                capabilities |= resolve::CAP_POPUP_OPTIONS;
            } else {
                errors |= RESOLVE_POPUP_HOOK_FAILED;
            }
        }
        if let Some(registered_addr) = registered_addr {
            let created = unsafe {
                MH_CreateHook(
                    registered_addr,
                    hook_registered as *const () as *mut c_void,
                    ORIG_REGISTERED.as_ptr(),
                )
            };
            let enabled = if created == 0 {
                unsafe { MH_EnableHook(registered_addr) }
            } else {
                -1
            };
            if created == 0 && enabled == 0 {
                registered_ok = true;
            } else {
                errors |= RESOLVE_REGISTERED_HOOK_FAILED;
            }
        }
        if let Some(instance_addr) = instance_addr {
            let created = unsafe {
                MH_CreateHook(
                    instance_addr,
                    hook_instance_controls as *const () as *mut c_void,
                    ORIG_INSTANCE_CONTROLS.as_ptr(),
                )
            };
            let enabled = if created == 0 {
                unsafe { MH_EnableHook(instance_addr) }
            } else {
                -1
            };
            if created == 0 && enabled == 0 {
                instance_ok = true;
            } else {
                errors |= RESOLVE_INSTANCE_HOOK_FAILED;
            }
        }
        if registered_ok && instance_ok {
            capabilities |= resolve::CAP_BUTTON_CAPTIONS;
        }
        // The browser name feature is one capability with three cooperating
        // hooks. If any entry was not resolved, install none of them; if one
        // installation fails, leave BROWSER_NAMES_READY false so the others
        // cannot half-enable translations.
        if browser_ui_addr.is_some() && browser_rows_addr.is_some() && ui_tr_addr.is_some() {
            if let Some(addr) = browser_ui_addr {
                let created = unsafe {
                    MH_CreateHook(
                        addr,
                        hook_browser_ui as *const () as *mut c_void,
                        ORIG_BROWSER_UI.as_ptr(),
                    )
                };
                let enabled = if created == 0 {
                    unsafe { MH_EnableHook(addr) }
                } else {
                    -1
                };
                if created == 0 && enabled == 0 {
                    browser_ui_ok = true;
                } else {
                    errors |= RESOLVE_BROWSER_UI_HOOK_FAILED;
                }
            }
            if let Some(addr) = browser_rows_addr {
                let created = unsafe {
                    MH_CreateHook(
                        addr,
                        hook_browser_rows as *const () as *mut c_void,
                        ORIG_BROWSER_ROWS.as_ptr(),
                    )
                };
                let enabled = if created == 0 {
                    unsafe { MH_EnableHook(addr) }
                } else {
                    -1
                };
                if created == 0 && enabled == 0 {
                    browser_rows_ok = true;
                } else {
                    errors |= RESOLVE_BROWSER_ROWS_HOOK_FAILED;
                }
            }
            if let Some(addr) = ui_tr_addr {
                let created = unsafe {
                    MH_CreateHook(
                        addr,
                        hook_ui_tr as *const () as *mut c_void,
                        ORIG_UI_TR.as_ptr(),
                    )
                };
                let enabled = if created == 0 {
                    unsafe { MH_EnableHook(addr) }
                } else {
                    -1
                };
                if created == 0 && enabled == 0 {
                    ui_tr_ok = true;
                } else {
                    errors |= RESOLVE_UI_TR_HOOK_FAILED;
                }
            }
            if browser_ui_ok && browser_rows_ok && ui_tr_ok {
                BROWSER_NAMES_READY.store(true, Ordering::Release);
                capabilities |= resolve::CAP_BROWSER_NAMES;
                if resolution.browser_cache_refresh {
                    if let Some(addr) = browser_listed_addr {
                        if let Some(layout) = browser_listed_cache_layout(addr.cast::<u8>()) {
                            let _ = LISTED_CACHE_LAYOUT.set(layout);
                            let created = unsafe {
                                MH_CreateHook(
                                    addr,
                                    hook_browser_listed as *const () as *mut c_void,
                                    ORIG_BROWSER_LISTED.as_ptr(),
                                )
                            };
                            let enabled = if created == 0 {
                                unsafe { MH_EnableHook(addr) }
                            } else {
                                -1
                            };
                            if created == 0 && enabled == 0 {
                                // Direct row-cache invalidation is active.
                            } else {
                                errors |= RESOLVE_BROWSER_LISTED_HOOK_FAILED;
                            }
                        } else {
                            errors |= RESOLVE_BROWSER_LISTED_HOOK_FAILED;
                        }
                    }
                }
            }
        }
        // Timeline labels are cached in the panel's RowsCache. Hook its
        // per-frame entry; one callable helper (the standalone toggle, or
        // 0.2.12's open_all fallback) must resolve before this optional
        // refresh is enabled.
        let timeline_helper_addr = timeline_toggle_addr.or(timeline_open_all_addr);
        if let (Some(addr), Some(helper_addr)) = (timeline_ui_addr, timeline_helper_addr) {
            let created = unsafe {
                MH_CreateHook(
                    addr,
                    hook_timeline_ui as *const () as *mut c_void,
                    ORIG_TIMELINE_UI.as_ptr(),
                )
            };
            let enabled = if created == 0 {
                unsafe { MH_EnableHook(addr) }
            } else {
                -1
            };
            if created == 0 && enabled == 0 {
                if timeline_toggle_addr.is_some() {
                    TIMELINE_TOGGLE.store(helper_addr, Ordering::Release);
                } else {
                    TIMELINE_OPEN_ALL.store(helper_addr, Ordering::Release);
                }
                TIMELINE_REFRESH_READY.store(true, Ordering::Release);
                capabilities |= resolve::CAP_TIMELINE_REFRESH;
            } else {
                errors |= RESOLVE_TIMELINE_UI_HOOK_FAILED;
            }
        }
    }
    state_write_u32(52, resolution.effect_name.unwrap_or(0) as u32);
    state_write_u32(56, resolution.param_label.unwrap_or(0) as u32);
    state_write_u32(60, errors);
    state_write_u32(64, resolution.popup_items.unwrap_or(0) as u32);
    state_write_u32(68, resolution.registered.unwrap_or(0) as u32);
    state_write_u32(72, resolution.instance_controls.unwrap_or(0) as u32);
    state_write_u32(92, resolution.browser_ui.unwrap_or(0) as u32);
    state_write_u32(96, resolution.browser_rows.unwrap_or(0) as u32);
    state_write_u32(100, resolution.ui_tr.unwrap_or(0) as u32);
    state_write_u32(112, resolution.timeline_ui.unwrap_or(0) as u32);
    state_write_u32(116, resolution.timeline_toggle.unwrap_or(0) as u32);
    state_write_u32(48, capabilities);
    state_write_u32(44, HOOK_ABI_VERSION);
    state_write_u32(
        40,
        if init == 0 && capabilities != 0 {
            INIT_READY
        } else {
            INIT_FAILED
        },
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(text: &str, include_categories: bool) -> Dictionary {
        parse_document(text, "test", include_categories).unwrap()
    }

    fn identity(
        match_name: &str,
        param_id: u32,
        role: &str,
        choice: Option<u32>,
        source: &str,
    ) -> (String, u32, String, Option<u32>, String) {
        (
            match_name.to_owned(),
            param_id,
            role.to_owned(),
            choice,
            source.to_owned(),
        )
    }

    fn merge_user_for_test(dictionary: &mut Dictionary, text: &str) {
        merge_user_document(dictionary, text, "test-user", true);
        dictionary.prepare_button_groups();
        dictionary.prepare_browser_effect_names();
    }

    #[test]
    fn browser_name_index_keeps_scoped_sources_and_skips_ambiguity() {
        let text = r#"{
            "schema_version": 2,
            "effects": [
                {"match_name":"A","source":"Same","zh":"共同","en":"Same"},
                {"match_name":"B","source":"Same","zh":"共同","en":"Same"},
                {"match_name":"C","source":"Amb","zh":"甲","en":"Amb"},
                {"match_name":"D","source":"Amb","zh":"乙","en":"Amb"},
                {"match_name":"E","source":" Missing","zh":"保留缩进","en":"Missing"}
            ],
            "categories": [
                {"source":"Cat","zh":"分类","en":"Cat"}
            ]
        }"#;
        let mut dictionary = parse(text, true);
        dictionary.prepare_browser_effect_names();

        let same = dictionary.browser_effect_names.get("Same").unwrap();
        assert_eq!(same.zh.as_deref(), Some("共同"));
        assert_eq!(same.en.as_deref(), Some("Same"));

        let ambiguous = dictionary.browser_effect_names.get("Amb").unwrap();
        assert!(ambiguous.zh.is_none());
        assert_eq!(ambiguous.en.as_deref(), Some("Amb"));

        let spaced = dictionary.browser_effect_names.get(" Missing").unwrap();
        assert_eq!(spaced.zh.as_deref(), Some("保留缩进"));
        assert_eq!(
            dictionary.categories.get("Cat").unwrap().zh.as_deref(),
            Some("分类")
        );
    }

    #[test]
    fn editor_compatible_documents_do_not_import_category_branch() {
        let text = r#"{
            "schema_version": 2,
            "categories": [{"source":"Cat","zh":"分类","en":"Cat"}]
        }"#;
        let dictionary = parse(text, false);
        assert!(dictionary.categories.is_empty());
    }

    #[test]
    fn public_and_ambiguous_parameters_resolve_in_order() {
        let base = parse(
            r#"{
                "schema_version": 3,
                "parameters": [
                    {"source":"Color","zh":"颜色","en":"Color"}
                ],
                "ambiguous_parameters": [
                    {"plugin":"S_Glow","source":"Color","zh":"辉光色"},
                    {"plugin":"Other","source":"Color","zh":"其他色"}
                ]
            }"#,
            false,
        );
        let mut dictionary = base;
        assert_eq!(
            dictionary.parameter_text("S_Glow", "Color", LANGUAGE_ZH),
            Some("辉光色")
        );
        assert_eq!(
            dictionary.parameter_text("Other", "Color", LANGUAGE_ZH),
            Some("其他色")
        );
        assert_eq!(
            dictionary.parameter_text("Unknown", "Color", LANGUAGE_ZH),
            Some("颜色")
        );
        // An ambiguous entry without an English field falls through to the
        // public English value instead of dropping the translation.
        assert_eq!(
            dictionary.parameter_text("S_Glow", "Color", LANGUAGE_EN),
            Some("Color")
        );
        assert_eq!(
            dictionary.parameter_text("S_Glow", "Missing", LANGUAGE_ZH),
            None
        );

        let override_doc = parse(
            r#"{
                "schema_version": 3,
                "parameters": [{"source":"Color","zh":"色彩"}],
                "ambiguous_parameters": [
                    {"plugin":"S_Glow","source":"Color","zh":"发光颜色"}
                ]
            }"#,
            false,
        );
        dictionary.merge(override_doc);
        assert_eq!(
            dictionary.parameter_text("S_Glow", "Color", LANGUAGE_ZH),
            Some("发光颜色")
        );
        assert_eq!(
            dictionary.parameter_text("Unknown", "Color", LANGUAGE_ZH),
            Some("色彩")
        );
        assert_eq!(
            dictionary.parameter_text("Unknown", "Color", LANGUAGE_EN),
            Some("Color")
        );
    }

    #[test]
    fn numeric_parameter_variants_use_base_translation_and_keep_affixes() {
        let dictionary = parse(
            r#"{
                "schema_version": 3,
                "parameters": [
                    {"source":"Float","zh":"浮点","en":"Float"},
                    {"source":"Generic Checkbox","zh":"通用复选框","en":"Generic Checkbox"},
                    {"source":"Point","zh":"点","en":"Point"},
                    {"source":"Gamma 2.2","zh":"伽马2.2","en":"Gamma 2.2"},
                    {"source":"S_WarpBubble","zh":"气泡","en":"S_WarpBubble"}
                ],
                "ambiguous_parameters": [
                    {"plugin":"S_Special","source":"Float","zh":"特殊浮点"}
                ]
            }"#,
            false,
        );
        let cases: [(&str, Option<&str>); 13] = [
            ("Float 774", Some("浮点 774")),
            ("Float 775", Some("浮点 775")),
            ("Generic Checkbox 110", Some("通用复选框 110")),
            ("Position 0", None),
            ("Position", None),
            ("1 Point 2", Some("1 点 2")),
            ("1 Point", Some("1 点")),
            ("Gamma 2.2", Some("伽马2.2")),
            ("Stamp1", None),
            ("S_WarpBubble2", None),
            ("1 2", None),
            ("A", None),
            ("保留 RGB", None),
        ];
        for (input, expected) in cases {
            assert_eq!(
                dictionary.parameter_text_owned("S_Effect", input, LANGUAGE_ZH).as_deref(),
                expected,
                "{input}"
            );
        }
        assert_eq!(
            dictionary.parameter_text_owned("S_Special", "Float 774", LANGUAGE_ZH).as_deref(),
            Some("特殊浮点 774")
        );
        assert_eq!(
            dictionary.parameter_text_owned("S_Effect", "Float 774", LANGUAGE_EN).as_deref(),
            Some("Float 774")
        );
        assert_eq!(numeric_variant_parts("Float 774"), Some(("Float", None, Some("774"))));
        assert_eq!(numeric_variant_parts("1 Point 2"), Some(("Point", Some("1"), Some("2"))));
        assert_eq!(numeric_variant_parts("Gamma 2.2"), None);
        assert_eq!(numeric_variant_parts("S_WarpBubble2"), None);
    }

    #[test]
    fn timeline_refresh_alternates_reserved_ids_only_on_generation_change() {
        let mut state = TimelineRefreshState {
            generation: 7,
            phase: 0,
        };
        assert_eq!(timeline_refresh_toggle(&mut state, 7), None);
        let first = timeline_refresh_toggle(&mut state, 8).unwrap();
        assert_eq!(timeline_refresh_toggle(&mut state, 8), None);
        let second = timeline_refresh_toggle(&mut state, 9).unwrap();
        let third = timeline_refresh_toggle(&mut state, 10).unwrap();
        assert_ne!(first, second);
        assert_eq!(first, third);
        assert!(TIMELINE_REFRESH_IDS.contains(&first));
        assert!(TIMELINE_REFRESH_IDS.contains(&second));

        // A panel first seen after the DLL was attached must refresh once even
        // if its cache predates the hook, then stay quiet on the same input.
        let mut first = TimelineRefreshState {
            generation: 42u32.wrapping_sub(1),
            phase: 0,
        };
        assert!(timeline_refresh_toggle(&mut first, 42).is_some());
        assert_eq!(timeline_refresh_toggle(&mut first, 42), None);
    }

    #[test]
    fn capture_metadata_accepts_only_plugin_owned_effects() {
        let builtin = EffectDef {
            match_name: "test.builtin.effect".to_owned(),
            name: "Built-in Effect".to_owned(),
            category: "Built-in".to_owned(),
            plugin: None,
            params: Vec::new(),
            thread_safe: false,
            gpu: false,
        };
        remember_plugin_effect(&builtin);
        assert!(!is_runtime_plugin_effect(&builtin.match_name));
        assert_eq!(capture_plugin_effect(&builtin.match_name), None);

        let plugin = EffectDef {
            match_name: "test.plugin.effect".to_owned(),
            name: "Vendor Glow".to_owned(),
            category: "Vendor Lighting".to_owned(),
            plugin: Some(bae_model::effect::PluginRef {
                id: "vendor.effects".to_owned(),
                version: "1.2.0".to_owned(),
            }),
            params: Vec::new(),
            thread_safe: true,
            gpu: false,
        };
        remember_plugin_effect(&plugin);
        assert!(is_runtime_plugin_effect(&plugin.match_name));
        assert_eq!(
            capture_plugin_effect(&plugin.match_name),
            Some(CapturedPluginEffect {
                name: "Vendor Glow".to_owned(),
                category: "Vendor Lighting".to_owned(),
                plugin_id: "vendor.effects".to_owned(),
            })
        );
    }

    #[test]
    fn deleted_mask_removes_builtin_entries_and_rebuilds_caches() {
        let mut dictionary = parse(
            r#"{
                "schema_version": 3,
                "effects": [
                    {"match_name":"S_Glow","source":"Glow","zh":"辉光","en":"Glow"},
                    {"match_name":"S_Keep","source":"Keep","zh":"保留","en":"Keep"}
                ],
                "categories": [
                    {"source":"Cat","zh":"分类","en":"Cat"},
                    {"source":"KeepCat","zh":"保留分类","en":"Keep Category"}
                ],
                "parameters": [
                    {"source":"Color","zh":"颜色","en":"Color"},
                    {"source":"Keep","zh":"保留","en":"Keep"}
                ],
                "ambiguous_parameters": [
                    {"plugin":"S_Glow","source":"GlowChoice","zh":"辉光选项","en":"Glow Choice"},
                    {"plugin":"S_Glow","source":"Solo","zh":"单独选择","en":"Solo Choice"},
                    {"plugin":"S_Keep","source":"Solo","zh":"保留单独","en":"Keep Solo"},
                    {"plugin":"Other","source":"GlowChoice","zh":"其他选项","en":"Other Choice"},
                    {"plugin":"S_Keep","source":"Color","zh":"保留颜色","en":"Keep Color"}
                ],
                "parameter_identities": [
                    {"match_name":"S_Glow","param_id":1,"role":"label","source":"Color","zh":"颜色标签","en":"Color Label"},
                    {"match_name":"S_Glow","param_id":2,"role":"choice","choice":1,"source":"Color","zh":"颜色选项","en":"Color Choice"},
                    {"match_name":"S_Glow","param_id":3,"role":"button_caption","source":"Color","zh":"颜色按钮","en":"Color Button"},
                    {"match_name":"S_Keep","param_id":1,"role":"label","source":"Color","zh":"保留颜色标签","en":"Keep Color Label"},
                    {"match_name":"S_Glow","param_id":1,"role":"label","source":"Keep","zh":"保留标签","en":"Keep Label"},
                    {"match_name":"S_Glow","param_id":1,"role":"button_caption","source":"GlowChoice","zh":"辉光按钮","en":"Glow Button"},
                    {"match_name":"S_Keep","param_id":1,"role":"button_caption","source":"GlowChoice","zh":"保留选项按钮","en":"Keep Choice Button"},
                    {"match_name":"S_Glow","param_id":2,"role":"label","source":"Solo","zh":"单独标签","en":"Solo Label"},
                    {"match_name":"S_Keep","param_id":1,"role":"label","source":"Solo","zh":"保留单独标签","en":"Keep Solo Label"}
                ]
            }"#,
            true,
        );
        dictionary.prepare_button_groups();
        dictionary.prepare_browser_effect_names();
        assert!(dictionary.browser_effect_names.contains_key("Glow"));
        assert!(dictionary.button_groups.contains_key("S_Glow"));

        let user_text = r#"{
            "schema_version": 3,
            "deleted": {
                "effects": ["S_Glow", "", "S_Glow", "Missing"],
                "categories": ["Cat"],
                "parameters": ["Color"],
                "ambiguous_parameters": [
                    {"plugin":"S_Glow","source":"GlowChoice"},
                    {"plugin":"S_Glow","source":"Solo"},
                    {"plugin":"Absent","source":"Solo"}
                ]
            }
        }"#;
        merge_user_for_test(&mut dictionary, user_text);

        assert!(!dictionary.effects.contains_key("S_Glow"));
        assert!(!dictionary.effect_sources.contains_key("S_Glow"));
        assert_eq!(
            dictionary.effects.get("S_Keep").unwrap().zh.as_deref(),
            Some("保留")
        );
        assert_eq!(
            dictionary.effect_sources.get("S_Keep").map(String::as_str),
            Some("Keep")
        );

        assert!(!dictionary.categories.contains_key("Cat"));
        assert_eq!(
            dictionary.categories.get("KeepCat").unwrap().zh.as_deref(),
            Some("保留分类")
        );

        assert!(!dictionary.public_parameters.contains_key("Color"));
        assert_eq!(
            dictionary
                .public_parameters
                .get("Keep")
                .unwrap()
                .zh
                .as_deref(),
            Some("保留")
        );

        assert!(!dictionary.ambiguous_parameters.contains_key("S_Glow"));
        assert!(!dictionary.ambiguous_parameters.contains_key("Absent"));
        assert_eq!(
            dictionary
                .ambiguous_parameters
                .get("Other")
                .unwrap()
                .get("GlowChoice")
                .unwrap()
                .zh
                .as_deref(),
            Some("其他选项")
        );
        assert_eq!(
            dictionary
                .ambiguous_parameters
                .get("S_Keep")
                .unwrap()
                .get("Solo")
                .unwrap()
                .zh
                .as_deref(),
            Some("保留单独")
        );

        assert_eq!(
            dictionary.parameter_text("S_Glow", "Color", LANGUAGE_ZH),
            None
        );
        assert_eq!(
            dictionary.parameter_text("S_Glow", "GlowChoice", LANGUAGE_ZH),
            None
        );
        assert_eq!(
            dictionary.parameter_text("S_Glow", "Solo", LANGUAGE_ZH),
            None
        );
        assert_eq!(
            dictionary.parameter_text("NoAmbiguity", "Color", LANGUAGE_ZH),
            None
        );
        assert_eq!(
            dictionary.parameter_text("Other", "GlowChoice", LANGUAGE_ZH),
            Some("其他选项")
        );
        assert_eq!(
            dictionary.parameter_text("S_Keep", "Solo", LANGUAGE_ZH),
            Some("保留单独")
        );
        assert_eq!(
            dictionary.parameter_text("NoAmbiguity", "Keep", LANGUAGE_ZH),
            Some("保留")
        );

        // Public deletion clears every legacy identity role with that source,
        // regardless of effect. Ambiguous deletion is scoped to its plugin.
        assert!(!dictionary.parameters.keys().any(|key| key.4 == "Color"));
        assert!(
            !dictionary
                .parameters
                .keys()
                .any(|key| key.0 == "S_Glow" && key.4 == "GlowChoice")
        );
        assert!(
            !dictionary
                .parameters
                .keys()
                .any(|key| key.0 == "S_Glow" && key.4 == "Solo")
        );
        assert!(dictionary.parameters.contains_key(&identity(
            "S_Keep",
            1,
            "button_caption",
            None,
            "GlowChoice"
        )));
        assert!(dictionary.parameters.contains_key(&identity(
            "S_Keep", 1, "label", None, "Solo"
        )));
        assert!(dictionary.parameters.contains_key(&identity(
            "S_Glow", 1, "label", None, "Keep"
        )));

        // Caches prepared before the deletion must be rebuilt from post-mask
        // data; stale Glow/S_Glow entries cannot survive.
        assert!(!dictionary.browser_effect_names.contains_key("Glow"));
        assert!(dictionary.browser_effect_names.contains_key("Keep"));
        assert!(!dictionary.button_groups.contains_key("S_Glow"));
        let keep_groups = dictionary.button_groups.get("S_Keep").unwrap();
        let group = keep_groups
            .iter()
            .find(|group| group.param_id == 1)
            .unwrap();
        assert_eq!(group.label_source.as_deref(), Some("Solo"));
        assert_eq!(
            group
                .label_text
                .as_ref()
                .and_then(|text| text.zh.as_deref()),
            Some("保留单独标签")
        );
        assert!(
            group
                .rules
                .iter()
                .any(|rule| rule.source == "GlowChoice")
        );
    }

    #[test]
    fn user_overrides_after_mask_restore_deleted_entries() {
        let mut dictionary = parse(
            r#"{
                "schema_version": 3,
                "effects": [
                    {"match_name":"S_Glow","source":"Glow","zh":"内置辉光","en":"Builtin Glow"}
                ],
                "categories": [
                    {"source":"Cat","zh":"内置分类","en":"Builtin Cat"}
                ],
                "parameters": [
                    {"source":"Color","zh":"内置颜色","en":"Builtin Color"}
                ],
                "ambiguous_parameters": [
                    {"plugin":"S_Glow","source":"GlowChoice","zh":"内置选项","en":"Builtin Choice"}
                ],
                "parameter_identities": [
                    {"match_name":"S_Glow","param_id":1,"role":"label","source":"Color","zh":"内置颜色标签","en":"Builtin Color Label"},
                    {"match_name":"S_Glow","param_id":1,"role":"button_caption","source":"GlowChoice","zh":"内置按钮","en":"Builtin Button"}
                ]
            }"#,
            true,
        );
        let user_text = r#"{
            "schema_version": 3,
            "deleted": {
                "effects": ["S_Glow"],
                "categories": ["Cat"],
                "parameters": ["Color"],
                "ambiguous_parameters": [
                    {"plugin":"S_Glow","source":"GlowChoice"}
                ]
            },
            "effects": [
                {"match_name":"S_Glow","source":"Glow","zh":"用户辉光","en":"User Glow"}
            ],
            "categories": [
                {"source":"Cat","zh":"用户分类","en":"User Cat"}
            ],
            "parameters": [
                {"source":"Color","zh":"用户颜色","en":"User Color"}
            ],
            "ambiguous_parameters": [
                {"plugin":"S_Glow","source":"GlowChoice","zh":"用户选项","en":"User Choice"}
            ],
            "parameter_identities": [
                {"match_name":"S_Glow","param_id":1,"role":"label","source":"Color","zh":"用户颜色标签","en":"User Color Label"},
                {"match_name":"S_Glow","param_id":1,"role":"button_caption","source":"GlowChoice","zh":"用户按钮","en":"User Button"}
            ]
        }"#;
        merge_user_for_test(&mut dictionary, user_text);

        let effect = dictionary.effects.get("S_Glow").unwrap();
        assert_eq!(effect.zh.as_deref(), Some("用户辉光"));
        assert_eq!(effect.en.as_deref(), Some("User Glow"));
        assert_eq!(
            dictionary.effect_sources.get("S_Glow").map(String::as_str),
            Some("Glow")
        );
        let category = dictionary.categories.get("Cat").unwrap();
        assert_eq!(category.zh.as_deref(), Some("用户分类"));
        assert_eq!(category.en.as_deref(), Some("User Cat"));
        let public = dictionary.public_parameters.get("Color").unwrap();
        assert_eq!(public.zh.as_deref(), Some("用户颜色"));
        assert_eq!(public.en.as_deref(), Some("User Color"));
        let ambiguous = dictionary
            .ambiguous_parameters
            .get("S_Glow")
            .unwrap()
            .get("GlowChoice")
            .unwrap();
        assert_eq!(ambiguous.zh.as_deref(), Some("用户选项"));
        assert_eq!(ambiguous.en.as_deref(), Some("User Choice"));

        assert_eq!(
            dictionary.parameter_text("S_Glow", "Color", LANGUAGE_ZH),
            Some("用户颜色")
        );
        assert_eq!(
            dictionary.parameter_text("S_Glow", "Color", LANGUAGE_EN),
            Some("User Color")
        );
        assert_eq!(
            dictionary.parameter_text("S_Glow", "GlowChoice", LANGUAGE_ZH),
            Some("用户选项")
        );
        assert_eq!(
            dictionary.parameter_text("S_Glow", "GlowChoice", LANGUAGE_EN),
            Some("User Choice")
        );

        let label = dictionary
            .parameters
            .get(&identity("S_Glow", 1, "label", None, "Color"))
            .unwrap();
        assert_eq!(label.zh.as_deref(), Some("用户颜色标签"));
        assert_eq!(label.en.as_deref(), Some("User Color Label"));
        let button = dictionary
            .parameters
            .get(&identity("S_Glow", 1, "button_caption", None, "GlowChoice"))
            .unwrap();
        assert_eq!(button.zh.as_deref(), Some("用户按钮"));
        assert_eq!(button.en.as_deref(), Some("User Button"));

        let browser = dictionary.browser_effect_names.get("Glow").unwrap();
        assert_eq!(browser.zh.as_deref(), Some("用户辉光"));
        assert_eq!(browser.en.as_deref(), Some("User Glow"));
        let groups = dictionary.button_groups.get("S_Glow").unwrap();
        let group = groups
            .iter()
            .find(|group| group.param_id == 1)
            .unwrap();
        assert_eq!(group.label_source.as_deref(), Some("Color"));
        assert_eq!(
            group
                .label_text
                .as_ref()
                .and_then(|text| text.zh.as_deref()),
            Some("用户颜色标签")
        );
        let rule = group
            .rules
            .iter()
            .find(|rule| rule.source == "GlowChoice")
            .unwrap();
        assert_eq!(rule.text.zh.as_deref(), Some("用户按钮"));
        assert_eq!(rule.text.en.as_deref(), Some("User Button"));
    }

    #[test]
    fn ordinary_user_layer_without_deleted_still_merges() {
        let mut dictionary = parse(
            r#"{
                "schema_version": 3,
                "effects": [
                    {"match_name":"S_Glow","source":"Glow","zh":"内置辉光","en":"Builtin Glow"}
                ],
                "categories": [
                    {"source":"Cat","zh":"内置分类","en":"Builtin Cat"}
                ],
                "parameters": [
                    {"source":"Color","zh":"内置颜色","en":"Builtin Color"},
                    {"source":"Keep","zh":"保留","en":"Keep"}
                ],
                "ambiguous_parameters": [
                    {"plugin":"S_Glow","source":"Shared","zh":"内置共享","en":"Builtin Shared"},
                    {"plugin":"Other","source":"Shared","zh":"其他共享","en":"Other Shared"}
                ],
                "parameter_identities": [
                    {"match_name":"S_Glow","param_id":1,"role":"label","source":"Shared","zh":"内置共享标签","en":"Builtin Shared Label"}
                ]
            }"#,
            true,
        );
        let user_text = r#"{
            "schema_version": 3,
            "effects": [
                {"match_name":"S_Glow","source":"Glow","zh":"用户辉光","en":"User Glow"}
            ],
            "categories": [
                {"source":"Cat","zh":"用户分类","en":"User Category"}
            ],
            "parameters": [
                {"source":"Color","zh":"用户颜色","en":"User Color"}
            ],
            "ambiguous_parameters": [
                {"plugin":"S_Glow","source":"Shared","zh":"用户共享","en":"User Shared"}
            ]
        }"#;
        assert!(parse_deleted(user_text).is_empty());
        merge_user_for_test(&mut dictionary, user_text);

        assert_eq!(
            dictionary.effects.get("S_Glow").unwrap().zh.as_deref(),
            Some("用户辉光")
        );
        assert_eq!(
            dictionary.categories.get("Cat").unwrap().zh.as_deref(),
            Some("用户分类")
        );
        assert_eq!(
            dictionary.public_parameters.get("Color").unwrap().zh.as_deref(),
            Some("用户颜色")
        );
        assert_eq!(
            dictionary.public_parameters.get("Keep").unwrap().zh.as_deref(),
            Some("保留")
        );
        assert_eq!(
            dictionary.parameter_text("S_Glow", "Shared", LANGUAGE_ZH),
            Some("用户共享")
        );
        assert_eq!(
            dictionary.parameter_text("Other", "Shared", LANGUAGE_ZH),
            Some("其他共享")
        );
        assert_eq!(
            dictionary.parameter_text("NoPlugin", "Color", LANGUAGE_ZH),
            Some("用户颜色")
        );
        assert_eq!(
            dictionary.parameter_text("NoPlugin", "Keep", LANGUAGE_ZH),
            Some("保留")
        );
        assert_eq!(
            dictionary
                .parameters
                .get(&identity("S_Glow", 1, "label", None, "Shared"))
                .unwrap()
                .zh
                .as_deref(),
            Some("内置共享标签")
        );
        assert_eq!(
            dictionary
                .browser_effect_names
                .get("Glow")
                .unwrap()
                .zh
                .as_deref(),
            Some("用户辉光")
        );
    }

    #[test]
    fn targeted_deletion_leaves_other_plugins_and_sources() {
        let mut dictionary = parse(
            r#"{
                "schema_version": 3,
                "effects": [
                    {"match_name":"S_Glow","source":"Glow","zh":"辉光","en":"Glow"}
                ],
                "categories": [
                    {"source":"Cat","zh":"分类","en":"Cat"}
                ],
                "parameters": [
                    {"source":"Color","zh":"公共颜色","en":"Public Color"},
                    {"source":"Keep","zh":"保留公共","en":"Public Keep"}
                ],
                "ambiguous_parameters": [
                    {"plugin":"S_Glow","source":"Shared","zh":"辉光共享","en":"Glow Shared"},
                    {"plugin":"S_Glow","source":"KeepTerm","zh":"保留术语","en":"Keep Term"},
                    {"plugin":"Other","source":"Shared","zh":"其他共享","en":"Other Shared"},
                    {"plugin":"Other","source":"Color","zh":"其他颜色","en":"Other Color"}
                ],
                "parameter_identities": [
                    {"match_name":"S_Glow","param_id":1,"role":"label","source":"Color","zh":"辉光颜色标签","en":"Glow Color Label"},
                    {"match_name":"Other","param_id":1,"role":"label","source":"Color","zh":"其他颜色标签","en":"Other Color Label"},
                    {"match_name":"S_Glow","param_id":1,"role":"label","source":"Shared","zh":"辉光共享标签","en":"Glow Shared Label"},
                    {"match_name":"S_Glow","param_id":2,"role":"button_caption","source":"Shared","zh":"辉光共享按钮","en":"Glow Shared Button"},
                    {"match_name":"Other","param_id":1,"role":"label","source":"Shared","zh":"其他共享标签","en":"Other Shared Label"},
                    {"match_name":"S_Glow","param_id":1,"role":"label","source":"KeepTerm","zh":"辉光保留标签","en":"Glow Keep Label"},
                    {"match_name":"S_Glow","param_id":1,"role":"button_caption","source":"KeepTerm","zh":"辉光保留按钮","en":"Glow Keep Button"}
                ]
            }"#,
            true,
        );
        dictionary.prepare_button_groups();
        dictionary.prepare_browser_effect_names();
        assert!(
            dictionary
                .button_groups
                .get("S_Glow")
                .unwrap()
                .iter()
                .any(|group| group.param_id == 2)
        );

        let user_text = r#"{
            "schema_version": 3,
            "deleted": {
                "parameters": ["Color"],
                "ambiguous_parameters": [
                    {"plugin":"S_Glow","source":"Shared"}
                ]
            }
        }"#;
        merge_user_for_test(&mut dictionary, user_text);

        assert!(dictionary.effects.contains_key("S_Glow"));
        assert!(dictionary.categories.contains_key("Cat"));
        assert!(!dictionary.public_parameters.contains_key("Color"));
        assert!(dictionary.public_parameters.contains_key("Keep"));
        assert_eq!(
            dictionary.parameter_text("NoPlugin", "Color", LANGUAGE_ZH),
            None
        );
        assert_eq!(
            dictionary.parameter_text("NoPlugin", "Keep", LANGUAGE_ZH),
            Some("保留公共")
        );

        let glow = dictionary.ambiguous_parameters.get("S_Glow").unwrap();
        assert!(!glow.contains_key("Shared"));
        assert_eq!(
            glow.get("KeepTerm").unwrap().zh.as_deref(),
            Some("保留术语")
        );
        let other = dictionary.ambiguous_parameters.get("Other").unwrap();
        assert_eq!(other.get("Shared").unwrap().zh.as_deref(), Some("其他共享"));
        assert_eq!(other.get("Color").unwrap().zh.as_deref(), Some("其他颜色"));
        assert_eq!(
            dictionary.parameter_text("S_Glow", "Shared", LANGUAGE_ZH),
            None
        );
        assert_eq!(
            dictionary.parameter_text("Other", "Shared", LANGUAGE_ZH),
            Some("其他共享")
        );
        assert_eq!(
            dictionary.parameter_text("S_Glow", "KeepTerm", LANGUAGE_ZH),
            Some("保留术语")
        );

        assert!(!dictionary.parameters.keys().any(|key| key.4 == "Color"));
        assert!(
            !dictionary
                .parameters
                .keys()
                .any(|key| key.0 == "S_Glow" && key.4 == "Shared")
        );
        assert!(dictionary.parameters.contains_key(&identity(
            "Other", 1, "label", None, "Shared"
        )));
        assert!(dictionary.parameters.contains_key(&identity(
            "S_Glow", 1, "label", None, "KeepTerm"
        )));
        assert!(dictionary.parameters.contains_key(&identity(
            "S_Glow",
            1,
            "button_caption",
            None,
            "KeepTerm"
        )));

        assert!(dictionary.browser_effect_names.contains_key("Glow"));
        let groups = dictionary.button_groups.get("S_Glow").unwrap();
        assert!(groups.iter().all(|group| group.param_id != 2));
        let group = groups
            .iter()
            .find(|group| group.param_id == 1)
            .unwrap();
        assert_eq!(group.label_source.as_deref(), Some("KeepTerm"));
        assert!(group.rules.iter().any(|rule| rule.source == "KeepTerm"));
        assert!(group.rules.iter().all(|rule| rule.source != "Shared"));
    }

    #[test]
    fn malformed_deleted_does_not_drop_user_or_builtin_entries() {
        assert!(
            parse_deleted(r#"{"schema_version":3,"deleted":null}"#).is_empty()
        );
        assert!(
            parse_deleted(r#"{"schema_version":3,"deleted":[]}"#).is_empty()
        );
        assert!(parse_deleted(r#"{"schema_version":3,"deleted":{}}"#).is_empty());
        assert!(
            parse_deleted(
                r#"{"schema_version":3,"deleted":{
                    "effects":"S_Glow","categories":7,
                    "parameters":{},"ambiguous_parameters":"bad"
                }}"#
            )
            .is_empty()
        );
        assert!(
            parse_deleted(r#"{"schema_version":2,"deleted":{"effects":["S_Glow"]}}"#)
                .is_empty()
        );
        assert!(parse_deleted("not json").is_empty());

        let filtered = parse_deleted(
            r#"{
                "schema_version": 3,
                "deleted": {
                    "effects": ["", "  ", null, 7, "S_Glow", " S_Glow "],
                    "categories": ["Cat", false],
                    "parameters": [{"source":"Color"}, "Color"],
                    "ambiguous_parameters": [
                        null, 3, {}, {"plugin":"S_Glow"}, {"source":"Shared"},
                        {"plugin":"","source":"Shared"},
                        {"plugin":"S_Glow","source":42},
                        {"plugin":"Other","source":"Shared"}
                    ]
                }
            }"#,
        );
        assert_eq!(filtered.effects, vec!["S_Glow", " S_Glow "]);
        assert_eq!(filtered.categories, vec!["Cat"]);
        assert_eq!(filtered.parameters, vec!["Color"]);
        assert_eq!(
            filtered.ambiguous_parameters,
            vec![("Other".to_owned(), "Shared".to_owned())]
        );

        let mut dictionary = parse(
            r#"{
                "schema_version": 3,
                "effects": [
                    {"match_name":"S_Glow","source":"Glow","zh":"内置效果","en":"Builtin Effect"}
                ],
                "categories": [
                    {"source":"Cat","zh":"内置分类","en":"Builtin Cat"}
                ],
                "parameters": [
                    {"source":"Color","zh":"内置颜色","en":"Builtin Color"}
                ],
                "ambiguous_parameters": [
                    {"plugin":"S_Glow","source":"Shared","zh":"内置共享","en":"Builtin Shared"}
                ],
                "parameter_identities": [
                    {"match_name":"S_Glow","param_id":1,"role":"label","source":"Color","zh":"内置颜色标签","en":"Builtin Color Label"}
                ]
            }"#,
            true,
        );
        dictionary.prepare_button_groups();
        dictionary.prepare_browser_effect_names();
        let user_text = r#"{
            "schema_version": 3,
            "deleted": {
                "effects": "S_Glow",
                "categories": {},
                "parameters": 7,
                "ambiguous_parameters": "S_Glow"
            },
            "effects": [
                {"match_name":"UserEffect","source":"UserEffect","zh":"用户效果","en":"User Effect"}
            ],
            "categories": [
                {"source":"UserCat","zh":"用户分类","en":"User Category"}
            ],
            "parameters": [
                {"source":"UserColor","zh":"用户颜色","en":"User Color"}
            ],
            "ambiguous_parameters": [
                {"plugin":"UserPlugin","source":"UserTerm","zh":"用户歧义","en":"User Term"}
            ]
        }"#;
        assert!(parse_deleted(user_text).is_empty());
        merge_user_for_test(&mut dictionary, user_text);

        assert_eq!(
            dictionary.effects.get("S_Glow").unwrap().zh.as_deref(),
            Some("内置效果")
        );
        assert_eq!(
            dictionary.effects.get("UserEffect").unwrap().zh.as_deref(),
            Some("用户效果")
        );
        assert_eq!(
            dictionary.effect_sources.get("S_Glow").map(String::as_str),
            Some("Glow")
        );
        assert!(dictionary.categories.contains_key("Cat"));
        assert_eq!(
            dictionary.categories.get("UserCat").unwrap().zh.as_deref(),
            Some("用户分类")
        );
        assert_eq!(
            dictionary.public_parameters.get("Color").unwrap().zh.as_deref(),
            Some("内置颜色")
        );
        assert_eq!(
            dictionary
                .public_parameters
                .get("UserColor")
                .unwrap()
                .zh
                .as_deref(),
            Some("用户颜色")
        );
        assert_eq!(
            dictionary.parameter_text("S_Glow", "Shared", LANGUAGE_ZH),
            Some("内置共享")
        );
        assert_eq!(
            dictionary.parameter_text("UserPlugin", "UserTerm", LANGUAGE_ZH),
            Some("用户歧义")
        );
        assert_eq!(
            dictionary.parameter_text("NoPlugin", "Color", LANGUAGE_ZH),
            Some("内置颜色")
        );
        assert_eq!(
            dictionary
                .parameters
                .get(&identity("S_Glow", 1, "label", None, "Color"))
                .unwrap()
                .zh
                .as_deref(),
            Some("内置颜色标签")
        );
        assert_eq!(
            dictionary
                .browser_effect_names
                .get("Glow")
                .unwrap()
                .zh
                .as_deref(),
            Some("内置效果")
        );
        assert_eq!(
            dictionary
                .browser_effect_names
                .get("UserEffect")
                .unwrap()
                .zh
                .as_deref(),
            Some("用户效果")
        );
    }

    #[test]
    fn browser_listed_cache_layout_validates_tls_and_fields() {
        let mut code = [0u8; 0x120];
        let tls = 0x52usize;
        code[tls - 6..tls - 4].copy_from_slice(&[0x8b, 0x05]);
        let displacement = 0x1234i32;
        code[tls - 4..tls].copy_from_slice(&displacement.to_le_bytes());
        code[tls..tls + 9]
            .copy_from_slice(&[0x65, 0x48, 0x8b, 0x0c, 0x25, 0x58, 0x00, 0x00, 0x00]);
        code[tls + 9..tls + 13].copy_from_slice(&[0x48, 0x8b, 0x04, 0xc1]);
        code[tls + 13..tls + 16].copy_from_slice(&[0x4c, 0x8d, 0xa0]);
        code[tls + 16..tls + 20].copy_from_slice(&0x1538u32.to_le_bytes());
        code[0x90..0x95].copy_from_slice(&[0x49, 0x8d, 0x54, 0x24, 0x08]);
        code[0xa0..0xa7].copy_from_slice(&[0x41, 0x8a, 0x44, 0x24, 0x28, 0x3c, 0x02]);

        let layout = browser_listed_cache_layout(code.as_ptr()).unwrap();
        assert_eq!(layout.cell_offset, 0x1538);
        assert_eq!(
            layout.tls_index_address,
            code.as_ptr() as usize + tls + displacement as usize
        );

        code[tls - 6] = 0;
        assert!(browser_listed_cache_layout(code.as_ptr()).is_none());
    }
}
