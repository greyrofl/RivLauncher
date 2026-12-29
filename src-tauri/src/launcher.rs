use futures_util::future::join_all;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

const MAVEN_FORGE: &str = "https://maven.minecraftforge.net/";
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;
const MAVEN_MOJANG: &str = "https://libraries.minecraft.net/";
const FABRIC_META: &str = "https://meta.fabricmc.net";
const FABRIC_MAVEN: &str = "https://maven.fabricmc.net/";
const VERSION_MANIFEST: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const RESOURCES: &str = "https://resources.download.minecraft.net/";
const JAVA_RUNTIME_META_URL: &str =
    "https://piston-meta.mojang.com/v1/products/java-runtime/20258230/meta.json";
/// Одиночный архив JRE (Temurin/Adoptium): качается одним файлом, в отличие от
/// манифеста Mojang из сотен файлов, который на многих ПК рвётся на части.
const ADOPTIUM_JRE_URL: &str = "https://api.adoptium.net/v3/binary/latest/";
const LOKI_JAR_NAME: &str = "Loki-2.6.3.jar";
const LOKI_JAR_FILE: &str = "Loki.jar";
pub const AUTH_API_SERVER: &str = "https://rivcraft.ru/auth";
pub const AUTH_META_SERVER: &str = "https://rivcraft.ru/authlib-injector";
pub const DRASL_API_SERVER: &str = "https://rivcraft.ru/drasl";

const FORBIDDEN_KEYWORDS: &[&str] = &[
    "xray", "x-ray", "bxc", "bariton", "meteor", "wurst", "salhack", "liquidbounce",
    "impact", "future", "sigma", "inertia", "kisman", "kami", "aristois", "gameclients",
    "cheatutils", "advancedxray", "oreview", "freecam", "tracers",
];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchParams {
    pub instance_id: String,
    pub java_path: Option<String>,
    pub min_memory: Option<u32>,
    pub max_memory: Option<u32>,
    pub username: Option<String>,
    pub launch_args: Option<String>,
    pub access_token: Option<String>,
    pub uuid: Option<String>,
    /// Fallback, если в инстансе нет mmc-pack.json
    #[serde(default)]
    pub mc_version: Option<String>,
    /// "Forge" | "Fabric" — нормализуется normalize_loader
    #[serde(default)]
    pub modloader: Option<String>,
    /// Точная версия загрузчика; для Fabric допустим "latest"
    #[serde(default)]
    pub loader_version: Option<String>,
    /// Быстрые дополнения сборки, применяются поверх папки minecraft.
    #[serde(default)]
    pub patches: Vec<PackPatch>,
}

/// Дополнение сборки: zip, который распаковывается в корень `minecraft`.
#[derive(Deserialize, Clone, Debug)]
pub struct PackPatch {
    #[serde(default)]
    pub id: String,
    pub url: String,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub sha1: Option<String>,
    /// Файлы, которые нужно удалить перед распаковкой (относительно `minecraft`).
    #[serde(default)]
    pub remove: Vec<String>,
}

/// Тип мод-загрузчика инстанса
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Loader {
    Forge,
    Fabric,
}

/// Версии, определённые для инстанса
struct InstanceVersions {
    mc_version: String,
    loader: Loader,
    loader_version: String,
}

fn normalize_loader(s: &str) -> Option<Loader> {
    match s.trim().to_lowercase().as_str() {
        "forge" | "minecraftforge" | "net.minecraftforge" => Some(Loader::Forge),
        "fabric" | "fabricmc" | "fabric loader" | "net.fabricmc.fabricloader" => {
            Some(Loader::Fabric)
        }
        _ => None,
    }
}

/// Читает versions из instances/<id>/mmc-pack.json. None — файла нет/не парсится.
fn read_mmc_pack(instance_dir: &Path) -> Option<InstanceVersions> {
    let content = fs::read_to_string(instance_dir.join("mmc-pack.json")).ok()?;
    let pack: Value = serde_json::from_str(&content).ok()?;
    let comps = pack.get("components")?.as_array()?;
    let mut mc_version: Option<String> = None;
    let mut loader: Option<Loader> = None;
    let mut loader_version: Option<String> = None;
    for c in comps {
        let uid = c.get("uid").and_then(|u| u.as_str()).unwrap_or_default();
        let version = c
            .get("version")
            .and_then(|v| v.as_str())
            .map(|v| v.to_string());
        match uid {
            "net.minecraft" => mc_version = version,
            "net.minecraftforge" => {
                loader = Some(Loader::Forge);
                loader_version = version;
            }
            "net.fabricmc.fabricloader" => {
                loader = Some(Loader::Fabric);
                loader_version = version;
            }
            _ => {}
        }
    }
    let mc_version = mc_version?;
    let loader = loader?;
    Some(InstanceVersions {
        mc_version,
        loader,
        loader_version: loader_version.unwrap_or_else(|| "latest".to_string()),
    })
}

/// Разрешает версии: mmc-pack.json первичен, LaunchParams — фолбэк.
fn resolve_versions(
    instance_dir: &Path,
    params: &LaunchParams,
) -> Result<InstanceVersions, String> {
    if let Some(v) = read_mmc_pack(instance_dir) {
        return Ok(v);
    }
    let loader = params
        .modloader
        .as_deref()
        .and_then(normalize_loader);
    let mc = params
        .mc_version
        .clone()
        .filter(|s| !s.is_empty());
    match (loader, mc) {
        (Some(Loader::Fabric), Some(mc)) => Ok(InstanceVersions {
            mc_version: mc,
            loader: Loader::Fabric,
            loader_version: params
                .loader_version
                .clone()
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "latest".to_string()),
        }),
        (Some(Loader::Forge), _) => Err(
            "В сборке нет mmc-pack.json, а версия Forge неизвестна. Переустановите сборку."
                .to_string(),
        ),
        _ => Err(
            "Не удалось определить Minecraft-версию и загрузчик сборки: отсутствует mmc-pack.json. \
             Переустановите сборку."
                .to_string(),
        ),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchResult {
    pub pid: u32,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ProgressStep {
    name: String,
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    percent: Option<u32>,
}

#[derive(Serialize, Clone)]
struct LaunchProgress {
    message: String,
    percent: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    indeterminate: Option<bool>,
    steps: Vec<ProgressStep>,
    #[serde(skip_serializing_if = "Option::is_none")]
    speed: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    eta: Option<u64>,
}

struct RateSample {
    pct: u32,
    time: Instant,
    bytes: u64,
}

struct LaunchCtx {
    app: AppHandle,
    steps: Mutex<Vec<ProgressStep>>,
    bytes: AtomicU64,
    rate: Mutex<Option<RateSample>>,
}

impl LaunchCtx {
    fn new(app: AppHandle, names: &[&str]) -> Self {
        let steps = names
            .iter()
            .map(|n| ProgressStep {
                name: n.to_string(),
                status: "pending".to_string(),
                percent: None,
            })
            .collect();
        LaunchCtx {
            app,
            steps: Mutex::new(steps),
            bytes: AtomicU64::new(0),
            rate: Mutex::new(None),
        }
    }

    fn mark(&self, idx: usize, status: &str) {
        if let Ok(mut steps) = self.steps.lock() {
            if let Some(step) = steps.get_mut(idx) {
                step.status = status.to_string();
                if status == "active" {
                    step.percent = Some(step.percent.unwrap_or(0));
                } else if status == "done" {
                    step.percent = Some(100);
                }
            }
        }
    }

    fn set_step_percent(&self, idx: usize, pct: u32) {
        if let Ok(mut steps) = self.steps.lock() {
            if let Some(step) = steps.get_mut(idx) {
                step.percent = Some(pct.min(100));
            }
        }
    }

    fn add_bytes(&self, n: u64) {
        self.bytes.fetch_add(n, Ordering::Relaxed);
    }

    fn sample_rate(&self, pct: u32) -> (Option<u64>, Option<u64>) {
        let now = Instant::now();
        let bytes = self.bytes.load(Ordering::Relaxed);
        let mut guard = match self.rate.lock() {
            Ok(g) => g,
            Err(_) => return (None, None),
        };
        let mut result = (None, None);
        if let Some(last) = guard.as_ref() {
            let dt = now.duration_since(last.time).as_secs_f64();
            if dt >= 0.2 {
                let db = bytes.saturating_sub(last.bytes) as f64;
                if db > 0.0 {
                    result.0 = Some((db / dt) as u64);
                }
                let dpct = pct.saturating_sub(last.pct) as f64;
                if dpct > 0.0 && dt > 0.0 {
                    let remaining = (100.0 - pct as f64).max(0.0);
                    let rate = dpct / dt;
                    if rate > 0.0 {
                        result.1 = Some((remaining / rate) as u64);
                    }
                }
                *guard = Some(RateSample { pct, time: now, bytes });
            }
        } else {
            *guard = Some(RateSample { pct, time: now, bytes });
        }
        result
    }

    fn emit(&self, message: String, percent: u32, indeterminate: Option<bool>) {
        let steps = match self.steps.lock() {
            Ok(s) => s.clone(),
            Err(_) => Vec::new(),
        };
        let (speed, eta) = self.sample_rate(percent);
        let _ = self.app.emit(
            "launch-progress",
            LaunchProgress {
                message,
                percent,
                indeterminate,
                steps,
                speed,
                eta,
            },
        );
    }

    fn emit_phase(&self, start_pct: u32, end_pct: u32, frac: f64, message: String) {
        let span = end_pct.saturating_sub(start_pct);
        let pct = start_pct + (span as f64 * frac.clamp(0.0, 1.0)) as u32;
        self.emit(message, pct.min(100), None);
    }
}

/// Имена шагов прогресса. Индексы STEP_* одинаковы для обоих загрузчиков —
/// меняются только подписи шагов 4 и 5.
fn step_names(loader: Loader) -> [&'static str; 9] {
    match loader {
        Loader::Forge => [
            "Загрузка Java",
            "Манифест",
            "Загрузка Minecraft",
            "Библиотеки Minecraft",
            "Forge установщик",
            "Библиотеки Forge",
            "Нативные библиотеки",
            "Ассеты",
            "Дополнения сборки",
        ],
        Loader::Fabric => [
            "Загрузка Java",
            "Манифест",
            "Загрузка Minecraft",
            "Библиотеки Minecraft",
            "Fabric профиль",
            "Библиотеки Fabric",
            "Нативные библиотеки",
            "Ассеты",
            "Дополнения сборки",
        ],
    }
}
const STEP_JAVA: usize = 0;
const STEP_MANIFEST: usize = 1;
const STEP_CLIENT: usize = 2;
const STEP_MC_LIBS: usize = 3;
const STEP_FORGE_INSTALLER: usize = 4;
const STEP_FORGE_LIBS: usize = 5;
const STEP_NATIVES: usize = 6;
const STEP_ASSETS: usize = 7;
const STEP_PATCHES: usize = 8;

struct LaunchInfo {
    main_class: String,
    jvm_args: Vec<String>,
    game_args: Vec<String>,
    game_dir: PathBuf,
}

pub fn launcher_dir() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        PathBuf::from(appdata).join(".riv_launcher")
    } else if let Some(home) = dirs::home_dir() {
        home.join(".riv_launcher")
    } else {
        PathBuf::from(".riv_launcher")
    }
}

pub fn instances_dir() -> PathBuf {
    let settings = launcher_dir().join("settings.json");
    if let Ok(text) = fs::read_to_string(&settings) {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) {
            if let Some(path) = value["instancesDir"].as_str() {
                let trimmed = path.trim();
                if !trimmed.is_empty() {
                    return PathBuf::from(trimmed);
                }
            }
        }
    }
    launcher_dir().join("instances")
}

fn loki_dir() -> PathBuf {
    launcher_dir().join("loki")
}

pub fn loki_jar_path() -> PathBuf {
    loki_dir().join(LOKI_JAR_FILE)
}

pub fn ensure_loki(app: &AppHandle) -> Result<PathBuf, String> {
    let dest = loki_jar_path();
    if dest.exists() {
        return Ok(dest);
    }
    ensure_dir(&loki_dir());

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(res) = app
        .path()
        .resolve(LOKI_JAR_NAME, tauri::path::BaseDirectory::Resource)
    {
        candidates.push(res);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join(LOKI_JAR_NAME));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join(LOKI_JAR_NAME));
    }

    for candidate in candidates {
        if candidate.exists() {
            fs::copy(&candidate, &dest)
                .map_err(|e| format!("Failed to extract Loki agent: {}", e))?;
            return Ok(dest);
        }
    }

    Err(format!(
        "{} not found. Reinstall the launcher (the agent should be bundled).",
        LOKI_JAR_NAME
    ))
}

pub fn instance_game_dir(instance_id: &str) -> PathBuf {
    let instance_dir = instances_dir().join(instance_id);
    let mc_dir = instance_dir.join("minecraft");
    if mc_dir.exists() {
        mc_dir
    } else {
        instance_dir
    }
}

fn backups_dir() -> PathBuf {
    launcher_dir().join("backups")
}

pub fn addon_manifest_path(instance_id: &str, addon_id: &str) -> PathBuf {
    launcher_dir()
        .join("addons")
        .join(instance_id)
        .join(format!(
            "{}.json",
            sanitize_file_name(addon_id)
        ))
}

fn sanitize_file_name(name: &str) -> String {
    name.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

/**
 * .jar-файлы внутри архива (пути от корня архива, всегда через «/»).
 *
 * Состав аддона определяем по архиву, а не по разнице содержимого папки до и
 * после распаковки: при повторной установке файлы уже на месте, и разница пуста.
 */
pub fn list_zip_jars(zip_path: &Path) -> Vec<String> {
    let Ok(file) = fs::File::open(zip_path) else {
        return vec![];
    };
    let Ok(mut archive) = zip::ZipArchive::new(file) else {
        return vec![];
    };
    let mut out = Vec::new();
    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let Some(name) = entry.enclosed_name() else {
            continue;
        };
        if name.extension().map(|e| e == "jar").unwrap_or(false) {
            out.push(name.to_string_lossy().replace('\\', "/"));
        }
    }
    out.sort();
    out.dedup();
    out
}

pub fn save_addon_manifest(instance_id: &str, addon_id: &str, mods: &[String]) -> Result<(), String> {
    let path = addon_manifest_path(instance_id, addon_id);
    if let Some(parent) = path.parent() {
        ensure_dir(parent);
    }
    let json = serde_json::json!({ "mods": mods });
    fs::write(&path, json.to_string()).map_err(|e| e.to_string())
}

pub fn load_addon_manifest(instance_id: &str, addon_id: &str) -> Vec<String> {
    let path = addon_manifest_path(instance_id, addon_id);
    let Ok(content) = fs::read_to_string(&path) else {
        return vec![];
    };
    serde_json::from_str::<serde_json::Value>(&content)
        .ok()
        .and_then(|v| {
            v.get("mods")
                .and_then(|m| m.as_array())
                .map(|a| {
                    a.iter()
                        // Манифесты, записанные лаунчером до нормализации путей,
                        // хранят «mods\\foo.jar» — приводим к «/».
                        .filter_map(|x| x.as_str().map(|s| s.replace('\\', "/")))
                        .collect()
                })
        })
        .unwrap_or_default()
}

const BACKUP_EXCLUDE: &[&str] = &["mods", "mmc-pack.json"];

fn copy_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    if src.is_dir() {
        fs::create_dir_all(dst)?;
        for entry in fs::read_dir(src)? {
            let entry = entry?;
            copy_recursive(&entry.path(), &dst.join(entry.file_name()))?;
        }
    } else {
        if let Some(parent) = dst.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::copy(src, dst)?;
    }
    Ok(())
}

pub fn backup_instance(instance_id: &str) -> Result<usize, String> {
    let game_dir = instance_game_dir(instance_id);
    if !game_dir.exists() {
        return Ok(0);
    }
    let backup = backups_dir().join(instance_id);
    let _ = fs::remove_dir_all(&backup);
    fs::create_dir_all(&backup).map_err(|e| e.to_string())?;
    let mut count = 0;
    let entries = fs::read_dir(&game_dir).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if BACKUP_EXCLUDE.contains(&name.as_str()) {
            continue;
        }
        copy_recursive(&entry.path(), &backup.join(&name)).map_err(|e| e.to_string())?;
        count += 1;
    }
    Ok(count)
}

#[derive(Serialize)]
pub struct InstanceEntry {
    pub name: String,
    pub is_dir: bool,
}

pub fn list_instance_entries(instance_id: &str) -> Result<Vec<InstanceEntry>, String> {
    let game_dir = instance_game_dir(instance_id);
    if !game_dir.exists() {
        return Ok(vec![]);
    }
    let mut entries = Vec::new();
    for entry in fs::read_dir(&game_dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let ft = entry.file_type().map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        if BACKUP_EXCLUDE.contains(&name.as_str()) {
            continue;
        }
        entries.push(InstanceEntry {
            name,
            is_dir: ft.is_dir(),
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

pub fn backup_selected(instance_id: &str, items: &[String]) -> Result<usize, String> {
    let game_dir = instance_game_dir(instance_id);
    if !game_dir.exists() {
        return Ok(0);
    }
    let backup = backups_dir().join(instance_id);
    let _ = fs::remove_dir_all(&backup);
    fs::create_dir_all(&backup).map_err(|e| e.to_string())?;
    let mut count = 0;
    for item in items {
        if BACKUP_EXCLUDE.contains(&item.as_str()) {
            continue;
        }
        let src = game_dir.join(item);
        if src.exists() {
            copy_recursive(&src, &backup.join(item)).map_err(|e| e.to_string())?;
            count += 1;
        }
    }
    Ok(count)
}

pub fn restore_backup(instance_id: &str) -> Result<usize, String> {
    let backup = backups_dir().join(instance_id);
    if !backup.exists() {
        return Ok(0);
    }
    let game_dir = instance_game_dir(instance_id);
    fs::create_dir_all(&game_dir).map_err(|e| e.to_string())?;
    let mut count = 0;
    let entries = fs::read_dir(&backup).map_err(|e| e.to_string())?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if BACKUP_EXCLUDE.contains(&name.as_str()) {
            continue;
        }
        copy_recursive(&entry.path(), &game_dir.join(&name)).map_err(|e| e.to_string())?;
        count += 1;
    }
    Ok(count)
}

fn instances_meta_path() -> PathBuf {
    launcher_dir().join("instances_meta.json")
}

pub fn start_installed_launcher() -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            candidates.push(PathBuf::from(&local).join("Programs\\Riv Launcher\\Riv Launcher.exe"));
        }
        candidates.push(PathBuf::from("C:\\Program Files\\Riv Launcher\\Riv Launcher.exe"));
        candidates.push(PathBuf::from("C:\\Program Files (x86)\\Riv Launcher\\Riv Launcher.exe"));
        for cand in &candidates {
            if cand.exists() {
                return std::process::Command::new(cand)
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .map_err(|e| e.to_string())
                    .map(|_| ());
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = std::process::Command::new("RivLauncher")
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Err("Не удалось найти установленный лаунчер".to_string())
}

pub fn get_installed_version(instance_id: &str) -> Option<String> {
    let path = instances_meta_path();
    let content = fs::read_to_string(&path).ok()?;
    let map: serde_json::Map<String, Value> = serde_json::from_str(&content).ok()?;
    map.get(instance_id)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

pub fn set_installed_version(instance_id: &str, version: &str) -> Result<(), String> {
    let path = instances_meta_path();
    let mut map: serde_json::Map<String, Value> = if path.exists() {
        fs::read_to_string(&path)
            .ok()
            .and_then(|c| serde_json::from_str(&c).ok())
            .unwrap_or_default()
    } else {
        serde_json::Map::new()
    };
    map.insert(
        instance_id.to_string(),
        Value::String(version.to_string()),
    );
    let json = serde_json::to_string(&map).map_err(|e| e.to_string())?;
    ensure_dir(&launcher_dir());
    fs::write(path, json).map_err(|e| e.to_string())
}

pub fn get_all_installed_versions() -> HashMap<String, String> {
    let path = instances_meta_path();
    if !path.exists() {
        return HashMap::new();
    }
    let content = fs::read_to_string(&path).unwrap_or_default();
    let map: serde_json::Map<String, Value> =
        serde_json::from_str(&content).unwrap_or_default();
    map.into_iter()
        .filter_map(|(k, v)| v.as_str().map(|s| (k, s.to_string())))
        .collect()
}

fn libraries_dir() -> PathBuf {
    launcher_dir().join("cache").join("libraries")
}

fn versions_dir() -> PathBuf {
    launcher_dir().join("cache").join("versions")
}

fn assets_dir() -> PathBuf {
    launcher_dir().join("cache").join("assets")
}

fn asset_indexes_dir() -> PathBuf {
    assets_dir().join("indexes")
}

fn asset_objects_dir() -> PathBuf {
    assets_dir().join("objects")
}

fn natives_dir() -> PathBuf {
    launcher_dir().join("cache").join("natives")
}

fn installers_dir() -> PathBuf {
    launcher_dir().join("cache").join("installers")
}

fn java_dir() -> PathBuf {
    launcher_dir().join("java")
}

fn java_executable(component: &str) -> PathBuf {
    let name = if cfg!(windows) { "java.exe" } else { "java" };
    java_dir().join(component).join("bin").join(name)
}

/// Учитывает легаси-раскладку java/bin/java.exe (Java 17 без суффикса компонента).
fn java_executable_with_legacy(component: &str) -> PathBuf {
    if component == "java-runtime-delta" {
        let name = if cfg!(windows) { "java.exe" } else { "java" };
        let legacy = java_dir().join("bin").join(name);
        if legacy.exists() {
            return legacy;
        }
    }
    java_executable(component)
}

/// Java-компонент, требуемый версией MC (java-runtime-delta = 17, gamma = 21).
fn required_java_component(mc_json: &Value) -> String {
    let jv = mc_json.get("javaVersion");
    jv.and_then(|j| j.get("component"))
        .and_then(|c| c.as_str())
        .unwrap_or("java-runtime-delta")
        .to_string()
}

/// Старые сборки (1.7–1.16): им нужна Java 8, которую с одиночного архива
/// не взять — там допустима системная java как последний вариант.
fn is_legacy_component(component: &str) -> bool {
    component.starts_with("java-runtime-jre-legacy")
        || component.starts_with("java-runtime-alpha")
        || component.starts_with("java-runtime-beta")
}

/// Маркер успешной установки Java в каталог лаунчера. Пока файл отсутствует —
/// рантайм считается неполным/битым и переустанавливается при следующем запуске.
fn java_marker(component: &str) -> PathBuf {
    java_dir().join(component).join(".complete")
}

fn java_incomplete(component: &str) -> bool {
    !java_marker(component).exists()
}

pub fn ensure_dir(dir: &Path) {
    if !dir.exists() {
        let _ = fs::create_dir_all(dir);
    }
}

pub fn http_client() -> reqwest::Client {
    // Один общий клиент на процесс: переиспользует соединения (TLS/HTTP2)
    // между библиотеками, ассетами и Java-файлами вместо handshake на каждый файл.
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            http_client_builder()
                .build()
                .unwrap_or_else(|_| reqwest::Client::new())
        })
        .clone()
}

pub(crate) fn http_client_builder() -> reqwest::ClientBuilder {
    let mut builder = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")
        // Не даём TCP-соединению висеть бесконечно (например, на недоступном
        // прокси или перегруженном сервере). Это только установка соединения,
        // скачивание файлов может идти сколько угодно долго.
        .connect_timeout(std::time::Duration::from_secs(10));

    if let Some(proxy) = system_http_proxy() {
        builder = builder.proxy(proxy);
    }

    builder
}

#[cfg(target_os = "windows")]
fn system_http_proxy() -> Option<reqwest::Proxy> {
    use windows_registry::{Key, CURRENT_USER};

    let settings: Key = CURRENT_USER
        .open("Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings")
        .ok()?;
    if settings.get_u32("ProxyEnable").unwrap_or(0) == 0 {
        return None;
    }
    let server = settings.get_string("ProxyServer").ok()?;

    let https_addr = server
        .split(';')
        .find_map(|entry| {
            let mut parts = entry.split('=');
            match (parts.next(), parts.next()) {
                (Some("https"), Some(addr)) => Some(addr.to_string()),
                (Some("http"), Some(addr)) => Some(addr.to_string()),
                _ => None,
            }
        })
        .unwrap_or(server);

    let proxy_url = if https_addr.contains("://") {
        https_addr
    } else {
        format!("http://{}", https_addr)
    };

    let proxy = reqwest::Proxy::all(proxy_url).ok()?;

    let mut bypass: Vec<String> = vec![
        "localhost".to_string(),
        "127.0.0.1".to_string(),
        "::1".to_string(),
    ];
    if let Ok(override_list) = settings.get_string("ProxyOverride") {
        for entry in override_list.split(';') {
            let entry = entry.trim();
            if entry.is_empty() || entry.starts_with('<') {
                continue;
            }
            let host = entry.trim_start_matches("*.");
            if !bypass.iter().any(|b| b == host) {
                bypass.push(host.to_string());
            }
        }
    }
    let no_proxy = bypass.join(",");
    Some(proxy.no_proxy(reqwest::NoProxy::from_string(&no_proxy)))
}

#[cfg(not(target_os = "windows"))]
fn system_http_proxy() -> Option<reqwest::Proxy> {
    None
}

pub async fn fetch_json_public(url: &str) -> Result<Value, String> {
    fetch_json(url).await
}

async fn fetch_json(url: &str) -> Result<Value, String> {
    let resp = http_client().get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {} {}", resp.status(), url));
    }
    resp.json::<Value>().await.map_err(|e| e.to_string())
}

/// fetch_json с повторами: сеть на части ПК рвёт первый запрос.
async fn fetch_json_retry(url: &str) -> Result<Value, String> {
    let mut last_err = String::from("fetch failed");
    for attempt in 0..3u32 {
        match fetch_json(url).await {
            Ok(v) => return Ok(v),
            Err(e) => {
                last_err = e;
                tokio::time::sleep(Duration::from_millis(400 * (attempt as u64 + 1))).await;
            }
        }
    }
    Err(last_err)
}

async fn download_file(
    ctx: &LaunchCtx,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
) -> Result<(), String> {
    if dest.exists() {
        let valid = match expected_sha1 {
            Some(hash) => verify_sha1(dest, hash),
            None => true,
        };
        if valid {
            return Ok(());
        }
    }
    if let Some(parent) = dest.parent() {
        ensure_dir(parent);
    }
    // качаем во временный файл, чтобы оборванная загрузка не осталась в кэше
    let tmp = dest.with_extension("tmp");
    let resp = http_client().get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        let _ = fs::remove_file(&tmp);
        return Err(format!("HTTP {} {}", resp.status(), url));
    }
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    ctx.add_bytes(bytes.len() as u64);
    fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
    if let Some(hash) = expected_sha1 {
        if !verify_sha1(&tmp, hash) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("SHA-1 mismatch: {}", url));
        }
    }
    fs::rename(&tmp, dest).map_err(|e| e.to_string())
}

async fn download_file_progress(
    ctx: &LaunchCtx,
    url: &str,
    dest: &Path,
    message: &str,
    start_pct: u32,
    end_pct: u32,
    expected_sha1: Option<&str>,
) -> Result<(), String> {
    if dest.exists() {
        let valid = match expected_sha1 {
            Some(hash) => verify_sha1(dest, hash),
            None => true,
        };
        if valid {
            return Ok(());
        }
    }
    if let Some(parent) = dest.parent() {
        ensure_dir(parent);
    }
    let tmp = dest.with_extension("tmp");
    let resp = http_client().get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        let _ = fs::remove_file(&tmp);
        return Err(format!("HTTP {} {}", resp.status(), url));
    }
    let total = resp.content_length().unwrap_or(0);
    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();
    let mut out = tokio::fs::File::create(&tmp)
        .await
        .map_err(|e| e.to_string())?;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        downloaded += chunk.len() as u64;
        ctx.add_bytes(chunk.len() as u64);
        out.write_all(&chunk).await.map_err(|e| e.to_string())?;
        if total > 0 {
            let frac = downloaded as f64 / total as f64;
            let pct = start_pct + ((end_pct - start_pct) as f64 * frac) as u32;
            ctx.emit(message.to_string(), pct.min(end_pct), None);
        }
    }
    out.flush().await.map_err(|e| e.to_string())?;
    if let Some(hash) = expected_sha1 {
        if !verify_sha1(&tmp, hash) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("SHA-1 mismatch: {}", url));
        }
    }
    fs::rename(&tmp, dest).map_err(|e| e.to_string())
}

fn maven_path(maven: &str) -> String {
    let parts: Vec<&str> = maven.split(':').collect();
    let group = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    let mut classifier = "";
    let mut ext = "jar";
    if let Some(extra) = parts.get(3) {
        let mut sub = extra.split('@');
        if let Some(c) = sub.next() {
            if !c.is_empty() {
                classifier = c;
            }
        }
        if let Some(e) = sub.next() {
            if !e.is_empty() {
                ext = e;
            }
        }
    }
    let mut filename = format!("{}-{}", artifact, version);
    if !classifier.is_empty() {
        filename.push_str(&format!("-{}", classifier));
    }
    filename.push_str(&format!(".{}", ext));
    format!("{}/{}/{}/{}", group, artifact, version, filename)
}

fn maven_url(base: &str, rel: &str) -> String {
    format!("{}/{}", base.trim_end_matches('/'), rel)
}

async fn get_version_manifest() -> Result<Value, String> {
    fetch_json(VERSION_MANIFEST).await
}

async fn get_version_json(version: &str) -> Result<Value, String> {
    let manifest = get_version_manifest().await?;
    let versions = manifest
        .get("versions")
        .and_then(|v| v.as_array())
        .ok_or("versions not found in manifest")?;
    let entry = versions
        .iter()
        .find(|v| v.get("id").and_then(|i| i.as_str()) == Some(version))
        .ok_or_else(|| format!("Version {} not found", version))?;
    let url = entry
        .get("url")
        .and_then(|u| u.as_str())
        .ok_or("version url not found")?;
    fetch_json(url).await
}

fn get_forge_installer_url(mc_version: &str, forge_version: &str) -> String {
    format!(
        "{}net/minecraftforge/forge/{}-{}/forge-{}-{}-installer.jar",
        MAVEN_FORGE, mc_version, forge_version, mc_version, forge_version
    )
}

async fn get_forge_version_info(
    ctx: &LaunchCtx,
    mc_version: &str,
    forge_version: &str,
) -> Result<Value, String> {
    let installer_dest = installers_dir().join(format!("{}-{}-installer.jar", mc_version, forge_version));
    ensure_dir(&installers_dir());
    if !installer_dest.exists() {
        let url = get_forge_installer_url(mc_version, forge_version);
        download_file(ctx, &url, &installer_dest, None).await?;
    }
    let file = fs::File::open(&installer_dest).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    let mut entry = archive
        .by_name("version.json")
        .map_err(|e| e.to_string())?;
    let mut contents = String::new();
    entry.read_to_string(&mut contents).map_err(|e| e.to_string())?;
    serde_json::from_str(&contents).map_err(|e| e.to_string())
}

fn rules_allow(lib: &Value) -> bool {
    let Some(rules) = lib.get("rules").and_then(|r| r.as_array()) else {
        return true; // нет правил — библиотека разрешена на всех платформах
    };
    let os_name = if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    };
    let os_arch = if cfg!(target_arch = "x86") { "x86" } else { "x86_64" };
    // последнее совпавшее правило выигрывает
    let mut allowed = true;
    for r in rules {
        let action = r.get("action").and_then(|a| a.as_str()).unwrap_or("");
        match r.get("os") {
            None => allowed = action != "disallow",
            Some(os) => {
                let name_ok = os
                    .get("name")
                    .and_then(|n| n.as_str())
                    .map_or(true, |n| n == os_name);
                let arch_ok = os
                    .get("arch")
                    .and_then(|a| a.as_str())
                    .map_or(true, |a| a == os_arch);
                if name_ok && arch_ok {
                    allowed = action != "disallow";
                }
            }
        }
    }
    allowed
}

async fn download_libraries(
    ctx: &LaunchCtx,
    libs: &[Value],
    step_idx: usize,
    start_pct: u32,
    end_pct: u32,
) -> Result<Vec<PathBuf>, String> {
    ctx.mark(step_idx, "active");
    let mut results = Vec::new();
    let total = libs.len().max(1);
    for (idx, lib) in libs.iter().enumerate() {
        if !rules_allow(lib) {
            continue;
        }
        let maven_str = lib
            .get("name")
            .and_then(|n| n.as_str())
            .unwrap_or_default();
        let rel = maven_path(maven_str);
        let dest = libraries_dir().join(&rel);
        let expected_sha1 = lib
            .get("downloads")
            .and_then(|d| d.get("artifact"))
            .and_then(|a| a.get("sha1"))
            .and_then(|s| s.as_str());
        let exists_valid = dest.exists()
            && expected_sha1
                .map_or(true, |h| verify_sha1(&dest, h));
        if !exists_valid {
            let mut urls_to_try: Vec<String> = Vec::new();
            if let Some(u) = lib.get("url").and_then(|u| u.as_str()) {
                urls_to_try.push(maven_url(u, &rel));
            }
            urls_to_try.push(maven_url(MAVEN_MOJANG, &rel));
            urls_to_try.push(maven_url(FABRIC_MAVEN, &rel));
            urls_to_try.push(maven_url(MAVEN_FORGE, &rel));
            let mut ok = false;
            for url in &urls_to_try {
                if download_file(ctx, url, &dest, expected_sha1).await.is_ok() {
                    ok = true;
                    break;
                }
            }
            if !ok {
                return Err(format!("Library not found: {}", maven_str));
            }
        }
        results.push(dest);
        let done = idx + 1;
        if done % 5 == 0 || done >= total {
            let frac = done as f64 / total as f64;
            let step_pct = (done as f64 / total as f64 * 100.0) as u32;
            ctx.set_step_percent(step_idx, step_pct.min(100));
            ctx.emit_phase(start_pct, end_pct, frac, format!("Библиотеки: {}/{}", done, total));
        }
    }
    ctx.mark(step_idx, "done");
    Ok(results)
}

pub fn extract_zip_to(zip_path: &Path, out: &Path) -> std::io::Result<()> {
    let file = fs::File::open(zip_path)?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let entry_path = entry
            .enclosed_name()
            .ok_or_else(|| {
                std::io::Error::new(std::io::ErrorKind::InvalidData, "unsafe zip entry path")
            })?
            .to_path_buf();
        let full = out.join(&entry_path);
        if entry.is_dir() {
            fs::create_dir_all(&full)?;
            continue;
        }
        if let Some(parent) = full.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut file = fs::File::create(&full)?;
        std::io::copy(&mut entry, &mut file)?;
    }
    Ok(())
}

/// Безопасный путь для удаления файла из `minecraft` перед применением патча.
fn patch_remove_path(game_dir: &Path, rel: &str) -> Option<PathBuf> {
    let rel = rel.trim().replace('\\', "/");
    if rel.is_empty() {
        return None;
    }
    let p = Path::new(&rel);
    if p.is_absolute() {
        return None;
    }
    if p.components().any(|c| !matches!(c, std::path::Component::Normal(_))) {
        return None;
    }
    Some(game_dir.join(p))
}

/// Скачивает и применяет дополнения сборки поверх корня `minecraft`.
/// Состояние хранится в `instance_dir/.riv_patches.json`, чтобы не
/// перекачивать и не распаковывать уже применённое дополнение при каждом запуске.
async fn apply_pack_patches(
    ctx: &LaunchCtx,
    instance_dir: &Path,
    game_dir: &Path,
    patches: &[PackPatch],
    step_idx: usize,
) -> Result<(), String> {
    if patches.is_empty() {
        ctx.mark(step_idx, "done");
        return Ok(());
    }

    let state_path = instance_dir.join(".riv_patches.json");
    let mut applied: HashMap<String, String> = fs::read_to_string(&state_path)
        .ok()
        .and_then(|s| serde_json::from_str::<HashMap<String, String>>(&s).ok())
        .unwrap_or_default();

    for (index, patch) in patches.iter().enumerate() {
        let url = patch.url.trim();
        if url.is_empty() {
            return Err("В конфиге у дополнения сборки не указан URL".to_string());
        }
        let id = if patch.id.trim().is_empty() {
            use sha1::{Digest, Sha1};
            format!("{:x}", Sha1::digest(url.as_bytes()))
        } else {
            patch.id.trim().to_string()
        };
        let remove_list = patch
            .remove
            .iter()
            .map(|s| s.trim().replace('\\', "/"))
            .collect::<Vec<_>>()
            .join(",");
        let fingerprint = format!(
            "{}|{}|{}|{}",
            url,
            patch.version.clone().unwrap_or_default(),
            patch.sha1.clone().unwrap_or_default(),
            remove_list
        );
        if applied.get(&id).map(|v| v == &fingerprint).unwrap_or(false) {
            continue;
        }

        ctx.mark(step_idx, "active");
        let cache_dir = launcher_dir().join("cache").join("patches");
        ensure_dir(&cache_dir);
        use sha1::{Digest, Sha1};
        let cache_key = format!(
            "{:x}",
            Sha1::digest(format!("{}|{}", id, fingerprint).as_bytes())
        );
        let zip_path = cache_dir.join(format!("{}.zip", cache_key));
        let total = patches.len();
        let message = if total > 1 {
            format!("Загрузка дополнения сборки ({}/{})...", index + 1, total)
        } else {
            "Загрузка дополнения сборки...".to_string()
        };
        let start = 94 + ((index as u32 * 3) / total.max(1) as u32);
        let end = 94 + (((index as u32 + 1) * 3) / total.max(1) as u32);
        download_file_progress(
            ctx,
            url,
            &zip_path,
            &message,
            start.min(96),
            end.min(97),
            patch.sha1.as_deref(),
        )
        .await
        .map_err(|e| format!("Не удалось скачать дополнение сборки «{}»: {}", id, e))?;

        for rel in &patch.remove {
            if let Some(path) = patch_remove_path(game_dir, rel) {
                if path.is_dir() {
                    let _ = fs::remove_dir_all(&path);
                } else if path.exists() {
                    let _ = fs::remove_file(&path);
                }
            }
        }

        ctx.emit("Применение дополнения сборки...".to_string(), end.min(97), Some(true));
        extract_zip_to(&zip_path, game_dir)
            .map_err(|e| format!("Не удалось распаковать дополнение сборки «{}»: {}", id, e))?;

        applied.insert(id, fingerprint);
        if let Ok(json) = serde_json::to_string_pretty(&applied) {
            let _ = fs::write(&state_path, json);
        }
    }

    ctx.mark(step_idx, "done");
    Ok(())
}

async fn extract_natives(
    ctx: &LaunchCtx,
    libs: &[Value],
    natives_dir: &Path,
    step_idx: usize,
    start_pct: u32,
    end_pct: u32,
) -> Result<(), String> {
    ensure_dir(natives_dir);
    let os = if cfg!(windows) {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    };
    let natives_libs: Vec<&Value> = libs
        .iter()
        .filter(|lib| {
            if !rules_allow(lib) {
                return false;
            }
            lib.get("natives")
                .and_then(|n| n.get(os))
                .is_some()
        })
        .collect();
    let total = natives_libs.len().max(1);
    for (idx, lib) in natives_libs.iter().enumerate() {
        if let Some(natives) = lib.get("natives") {
            if let Some(classifier) = natives.get(os).and_then(|c| c.as_str()) {
                let name = lib
                    .get("name")
                    .and_then(|n| n.as_str())
                    .unwrap_or_default();
                let rel = maven_path(&format!("{}:{}", name, classifier));
                let dest = libraries_dir().join(&rel);
                let expected_sha1 = lib
                    .get("downloads")
                    .and_then(|d| d.get("classifiers"))
                    .and_then(|c| c.get(classifier))
                    .and_then(|e| e.get("sha1"))
                    .and_then(|s| s.as_str());
                let exists_valid = dest.exists()
                    && expected_sha1
                        .map_or(true, |h| verify_sha1(&dest, h));
                if !exists_valid {
                    let mut urls: Vec<String> = Vec::new();
                    if let Some(u) = lib.get("url").and_then(|u| u.as_str()) {
                        urls.push(maven_url(u, &rel));
                    }
                    urls.push(maven_url(MAVEN_MOJANG, &rel));
                    urls.push(maven_url(FABRIC_MAVEN, &rel));
                    urls.push(maven_url(MAVEN_FORGE, &rel));
                    for url in &urls {
                        if download_file(ctx, url, &dest, expected_sha1).await.is_ok() {
                            break;
                        }
                    }
                }
                if dest.exists() {
                    let _ = extract_zip_to(&dest, natives_dir);
                }
                let done = idx + 1;
                let frac = done as f64 / total as f64;
                ctx.set_step_percent(step_idx, (frac * 100.0) as u32);
                ctx.emit_phase(start_pct, end_pct, frac, format!("Нативные библиотеки: {}/{}", done, total));
            }
        }
    }
    ctx.mark(step_idx, "done");
    Ok(())
}

fn merge_libs(mc_libs: &[Value], forge_libs: &[Value]) -> Vec<Value> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    let mut add = |libs: &[Value]| {
        for l in libs {
            let key = l.get("name").and_then(|n| n.as_str()).unwrap_or_default().to_string();
            if seen.insert(key) {
                out.push(l.clone());
            }
        }
    };
    add(mc_libs);
    add(forge_libs);
    out
}

async fn run_forge_installer(
    ctx: &LaunchCtx,
    mc_version: &str,
    forge_version: &str,
    java: &str,
    step_idx: usize,
    start_pct: u32,
    end_pct: u32,
) -> Result<(), String> {
    ctx.mark(step_idx, "active");
    ctx.emit("Запуск Forge установщика...".to_string(), start_pct, Some(true));
    let installer_dest = installers_dir().join(format!("{}-{}-installer.jar", mc_version, forge_version));
    ensure_dir(&installers_dir());
    if !installer_dest.exists() {
        let url = get_forge_installer_url(mc_version, forge_version);
        download_file(ctx, &url, &installer_dest, None).await?;
    }
    let cache = launcher_dir().join("cache").to_string_lossy().replace('\\', "/");
    let profiles = launcher_dir().join("cache").join("launcher_profiles.json");
    if !profiles.exists() {
        let _ = fs::write(&profiles, r#"{"profiles":{}}"#);
    }
    let output = tokio::process::Command::new(java)
        .arg("-jar")
        .arg(&installer_dest)
        .arg("--installClient")
        .arg(&cache)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .await
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        let msg = String::from_utf8_lossy(&output.stderr).to_string();
        return Err(format!(
            "Forge installer exited code {:?}\n{}",
            output.status.code(),
            msg
        ));
    }
    ctx.mark(step_idx, "done");
    ctx.emit("Forge установщик завершён".to_string(), end_pct, None);
    Ok(())
}

async fn download_assets(
    ctx: &LaunchCtx,
    asset_index_url: &str,
    asset_index_id: &str,
    step_idx: usize,
    start_pct: u32,
    end_pct: u32,
) -> Result<(), String> {
    ctx.mark(step_idx, "active");
    ctx.emit("Загрузка ассетов...".to_string(), start_pct, Some(true));
    let idx_dest = asset_indexes_dir().join(format!("{}.json", asset_index_id));
    if let Some(parent) = idx_dest.parent() {
        ensure_dir(parent);
    }
    // Индекс ассетов неизменяем для версии — читаем локальную копию,
    // а к Mojang обращаемся только если её ещё нет.
    let idx: Value = match fs::read_to_string(&idx_dest)
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
    {
        Some(cached) => cached,
        None => {
            let fetched = fetch_json(asset_index_url).await?;
            if let Ok(bytes) = serde_json::to_vec_pretty(&fetched) {
                let _ = fs::write(&idx_dest, bytes);
            }
            fetched
        }
    };

    let objects = idx
        .get("objects")
        .and_then(|o| o.as_object())
        .map(|m| {
            m.iter()
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect::<Vec<(String, Value)>>()
        })
        .unwrap_or_default();
    let total = objects.len();

    let mut pending: Vec<(String, PathBuf, String)> = Vec::new();
    for (_key, obj) in objects {
        let hash = obj
            .get("hash")
            .and_then(|h| h.as_str())
            .unwrap_or_default()
            .to_string();
        if hash.len() < 2 {
            continue;
        }
        let sub = &hash[..2];
        let dest = asset_objects_dir().join(sub).join(&hash);
        if dest.exists() {
            continue;
        }
        let url = format!("{}{}/{}", RESOURCES, sub, hash);
        pending.push((url, dest, hash));
    }

    let mut done = total.saturating_sub(pending.len());
    let mut since_emit = 0usize;
    let emit_progress = |done: usize| {
        let frac = if total > 0 {
            done as f64 / total as f64
        } else {
            1.0
        };
        ctx.set_step_percent(step_idx, (frac * 100.0) as u32);
        ctx.emit_phase(start_pct, end_pct, frac, format!("Ассеты: {}/{}", done, total));
    };
    let mut stream = futures_util::stream::iter(pending.into_iter().map(
        |(url, dest, hash)| async move {
            let _ = download_file(ctx, &url, &dest, Some(&hash)).await;
        },
    ))
    .buffer_unordered(16);
    while stream.next().await.is_some() {
        done += 1;
        since_emit += 1;
        if since_emit >= 10 || done >= total {
            since_emit = 0;
            emit_progress(done);
        }
    }
    if total > 0 && since_emit > 0 {
        emit_progress(done);
    }
    ctx.mark(step_idx, "done");
    Ok(())
}

async fn download_java_runtime(
    ctx: &LaunchCtx,
    component: &str,
    step_idx: usize,
    start_pct: u32,
    end_pct: u32,
) -> Result<PathBuf, String> {
    // Манифест всех рантаймов: meta[component][os-arch][0].manifest.url
    let runtimes = fetch_json_retry(JAVA_RUNTIME_META_URL).await?;
    let os_key = if cfg!(windows) {
        "windows-x64"
    } else if cfg!(target_os = "macos") {
        "macos-arm64" // используется практически только на windows-x64
    } else {
        "linux"
    };
    let entries = runtimes
        .get(component)
        .ok_or_else(|| format!("Java runtime component {} not found in meta", component))?
        .get(os_key)
        .and_then(|e| e.as_array())
        .ok_or_else(|| format!("Java runtime {} for {} not found", component, os_key))?;
    // предпочитаем полностью доступную запись (availability.progress == 1)
    let entry = entries
        .iter()
        .find(|e| {
            e.get("availability")
                .and_then(|a| a.get("progress"))
                .and_then(|p| p.as_f64())
                .map_or(false, |p| (p - 1.0).abs() < f64::EPSILON)
        })
        .or_else(|| entries.first())
        .ok_or_else(|| format!("Java runtime {} for {} is empty", component, os_key))?;
    let manifest_url = entry
        .get("manifest")
        .and_then(|m| m.get("url"))
        .and_then(|u| u.as_str())
        .ok_or("Java runtime manifest url not found")?;
    let manifest = fetch_json_retry(manifest_url).await?;
    let files = manifest
        .get("files")
        .and_then(|f| f.as_object())
        .ok_or("Java manifest: files not found")?;

    // список (относительный путь, url, sha1) только файловых записей
    let mut file_list: Vec<(String, String, String)> = Vec::new();
    for (rel, meta) in files {
        let typ = meta.get("type").and_then(|t| t.as_str()).unwrap_or("file");
        if typ == "directory" {
            continue;
        }
        let raw = meta.get("downloads").and_then(|d| d.get("raw"));
        let url = raw
            .and_then(|r| r.get("url"))
            .and_then(|u| u.as_str())
            .unwrap_or_default()
            .to_string();
        let sha1 = raw
            .and_then(|r| r.get("sha1"))
            .and_then(|s| s.as_str())
            .unwrap_or_default()
            .to_string();
        if url.is_empty() {
            continue;
        }
        file_list.push((rel.clone(), url, sha1));
    }

    ctx.mark(step_idx, "active");
    emit_indeterminate(ctx, "Загрузка Java...".to_string(), start_pct);
    let total = file_list.len();
    if total == 0 {
        return Err("Java manifest: empty file list".to_string());
    }

    // Первый проход: качаем пачками по 10, каждый файл со своим повтором.
    let mut pending: Vec<(String, String, String)> = Vec::new();
    let mut done = 0usize;
    for chunk in file_list.chunks(10) {
        let mut futures = Vec::new();
        for (rel, url, sha1) in chunk {
            let dest = java_dir().join(component).join(rel);
            let (rel_c, url_c, sha1_c) = (rel.clone(), url.clone(), sha1.clone());
            futures.push(async move {
                let mut last_err = String::new();
                for attempt in 0..2u32 {
                    match download_file(ctx, &url_c, &dest, Some(&sha1_c)).await {
                        Ok(()) => return Ok::<(), String>(()),
                        Err(e) => {
                            last_err = format!("{} ({})", e, rel_c);
                            tokio::time::sleep(Duration::from_millis(300 * (attempt as u64 + 1))).await;
                        }
                    }
                }
                Err(last_err)
            });
        }
        let results = join_all(futures).await;
        for (res, item) in results.into_iter().zip(chunk.iter()) {
            if res.is_err() {
                pending.push(item.clone());
            }
        }
        done += chunk.len();
        ctx.emit_phase(start_pct, end_pct, done as f64 / total as f64, format!("Загрузка Java..."));
    }

    // Второй проход: вручную доредим файлы, которые не скачались.
    if !pending.is_empty() {
        eprintln!("[java] {} files failed first pass, retrying", pending.len());
        let mut still = Vec::new();
        for (rel, url, sha1) in pending {
            let dest = java_dir().join(component).join(&rel);
            match download_file(ctx, &url, &dest, Some(&sha1)).await {
                Ok(()) => {}
                Err(e) => {
                    eprintln!("[java] failed to fetch {}: {}", rel, e);
                    still.push(rel);
                }
            }
        }
        if !still.is_empty() {
            return Err(format!(
                "Java runtime не докачался ({} файлов): {}",
                still.len(),
                still.first().cloned().unwrap_or_default()
            ));
        }
    }

    // Убеждаемся, что каждый файл на месте и цел, и пишем маркер завершённости.
    let mut missing: Vec<String> = Vec::new();
    for (rel, _, sha1) in &file_list {
        let dest = java_dir().join(component).join(rel);
        if !dest.exists() || !verify_sha1(&dest, sha1) {
            missing.push(rel.clone());
        }
    }
    if !missing.is_empty() {
        return Err(format!("Java runtime incomplete ({} files)", missing.len()));
    }
    let exe = java_executable(component);
    if !exe.exists() {
        return Err("Java runtime not found after download".to_string());
    }
    let _ = fs::write(java_marker(component), b"ok");
    ctx.mark(step_idx, "done");
    Ok(exe)
}

/// Запасной вариант: один zip-архив Temurin JRE вместо сотен файлов Mojang.
/// Разворачивается в тот же java_dir()/component, чтобы путь к java.exe не менялся.
async fn download_java_archive(
    ctx: &LaunchCtx,
    component: &str,
    step_idx: usize,
    start_pct: u32,
    end_pct: u32,
) -> Result<PathBuf, String> {
    let major = if component == "java-runtime-gamma" { "21" } else { "17" };
    let url = format!(
        "{}ga/windows/x64/jre/hotspot/normal/eclipse",
        format!("{}{}/", ADOPTIUM_JRE_URL, major)
    );

    let dest_root = java_dir().join(component);
    let zip_path = java_dir().join(format!("{}.zip", component));
    let tmp_dir = java_dir().join(format!("{}.tmp", component));

    ctx.mark(step_idx, "active");
    emit_indeterminate(ctx, "Загрузка Java (Temurin)...".to_string(), start_pct);
    download_file(ctx, &url, &zip_path, None)
        .await
        .map_err(|e| format!("Java archive download failed: {}", e))?;

    let _ = fs::remove_dir_all(&tmp_dir);
    let _ = fs::remove_dir_all(&dest_root);
    ensure_dir(&tmp_dir);
    extract_zip_to(&zip_path, &tmp_dir).map_err(|e| format!("Java archive extract failed: {}", e))?;

    // У Temurin архив раскладывается в единственную папку версии:
    // переносим её содержимое наверх, чтобы заработал java_executable(component).
    let inner = fs::read_dir(&tmp_dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .find(|p| p.is_dir())
        .ok_or("Java archive: version folder not found")?;

    ensure_dir(&dest_root);
    for entry in fs::read_dir(&inner).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name();
        let from = entry.path();
        let to = dest_root.join(&name);
        let _ = fs::remove_dir_all(&to);
        let _ = fs::remove_file(&to);
        fs::rename(&from, &to).map_err(|e| format!("Java archive move failed: {}", e))?;
    }
    let _ = fs::remove_dir_all(&tmp_dir);
    let _ = fs::remove_file(&zip_path);

    let exe = java_executable(component);
    if !exe.exists() {
        return Err("Java runtime not found after archive install".to_string());
    }
    let _ = fs::write(java_marker(component), b"ok");
    ctx.emit_phase(start_pct, end_pct, 1.0, "Java готова".to_string());
    ctx.mark(step_idx, "done");
    Ok(exe)
}

fn verify_sha1(path: &Path, expected: &str) -> bool {
    if expected.is_empty() {
        return true;
    }
    let Ok(data) = fs::read(path) else {
        return false;
    };
    use sha1::{Digest, Sha1};
    let mut hasher = Sha1::new();
    hasher.update(&data);
    let actual = format!("{:x}", hasher.finalize());
    actual.eq_ignore_ascii_case(expected)
}

fn emit_indeterminate(ctx: &LaunchCtx, message: String, percent: u32) {
    ctx.emit(message, percent, Some(true));
}

fn sub_game_arg(
    arg: &str,
    username: &str,
    mc_version: &str,
    game_dir: &str,
    assets_dir: &str,
    asset_index: &str,
    uuid: &str,
    access_token: &str,
) -> Option<String> {
    let mut a = arg.to_string();
    a = a.replace("${auth_player_name}", username);
    a = a.replace("${version_name}", mc_version);
    a = a.replace("${game_directory}", game_dir);
    a = a.replace("${assets_root}", assets_dir);
    a = a.replace("${assets_index_name}", asset_index);
    a = a.replace("${auth_uuid}", uuid);
    a = a.replace("${auth_access_token}", access_token);
    a = a.replace("${user_type}", "mojang");
    a = a.replace("${version_type}", "release");
    a = a.replace("${user_properties}", "{}");
    if a.is_empty() || a.contains("${") {
        return None;
    }
    Some(a)
}

/// Общие данные для обоих загрузчиков: результат шагов «Манифест» (уже сделан
/// префетчем в launch_minecraft), «Клиент MC» и «Библиотеки MC».
struct CommonLaunchData {
    mc_json: Value,
    mc_libs: Vec<Value>,
    mc_lib_paths: Vec<PathBuf>,
    client_jar: PathBuf,
}

/// Шаги 1-3: клиент и библиотеки Minecraft. Манифест префетчится в
/// launch_minecraft, сюда передаётся уже готовый mc_json.
async fn download_common_launch(
    ctx: &LaunchCtx,
    mc_json: &Value,
    mc_version: &str,
) -> Result<CommonLaunchData, String> {
    ctx.mark(STEP_CLIENT, "active");
    ctx.emit("Загрузка Minecraft...".to_string(), 14, None);
    let version_dir = versions_dir().join(mc_version);
    ensure_dir(&version_dir);
    let json_dest = version_dir.join(format!("{}.json", mc_version));
    if !json_dest.exists() {
        if let Ok(bytes) = serde_json::to_vec(mc_json) {
            let _ = fs::write(&json_dest, bytes);
        }
    }
    let client_dest = version_dir.join(format!("{}.jar", mc_version));
    if !client_dest.exists() {
        let client = mc_json
            .get("downloads")
            .and_then(|d| d.get("client"))
            .ok_or("client download info not found")?;
        let url = client
            .get("url")
            .and_then(|u| u.as_str())
            .ok_or("client download url not found")?;
        let sha1 = client.get("sha1").and_then(|s| s.as_str());
        download_file_progress(ctx, url, &client_dest, "Загрузка Minecraft...", 14, 18, sha1)
            .await?;
    }
    ctx.mark(STEP_CLIENT, "done");
    ctx.emit("Minecraft загружен".to_string(), 18, None);

    let mc_libs: Vec<Value> = mc_json
        .get("libraries")
        .and_then(|l| l.as_array())
        .cloned()
        .unwrap_or_default();
    let mc_lib_paths = download_libraries(ctx, &mc_libs, STEP_MC_LIBS, 18, 35).await?;

    Ok(CommonLaunchData {
        mc_json: mc_json.clone(),
        mc_libs,
        mc_lib_paths,
        client_jar: client_dest,
    })
}

/// Шаги 6-7: нативы и ассеты. Вызывается после слияния библиотек загрузчика.
async fn finish_common_launch(
    ctx: &LaunchCtx,
    common: &CommonLaunchData,
    all_libs: &[Value],
    mc_version: &str,
) -> Result<(PathBuf, String), String> {
    ctx.mark(STEP_NATIVES, "active");
    ctx.emit("Распаковка native библиотек...".to_string(), 70, Some(true));
    let natives_dir = natives_dir().join(mc_version);
    extract_natives(ctx, all_libs, &natives_dir, STEP_NATIVES, 70, 75).await?;

    let asset_index_id = common
        .mc_json
        .get("assetIndex")
        .and_then(|a| a.get("id"))
        .and_then(|i| i.as_str())
        .unwrap_or(mc_version)
        .to_string();
    if let Some(asset_url) = common
        .mc_json
        .get("assetIndex")
        .and_then(|a| a.get("url"))
        .and_then(|u| u.as_str())
    {
        let _ = download_assets(ctx, asset_url, &asset_index_id, STEP_ASSETS, 75, 95).await;
    }
    ctx.mark(STEP_ASSETS, "done");
    ctx.emit("Загрузка завершена".to_string(), 96, None);
    Ok((natives_dir, asset_index_id))
}

/// Проверяет, что Forge-инсталлятор уже сгенерировал свои client/universal jar.
fn forge_generated_jars_ready(mc_version: &str, forge_version: &str) -> bool {
    let base = format!("forge-{}-{}", mc_version, forge_version);
    let dir = libraries_dir()
        .join("net")
        .join("minecraftforge")
        .join("forge")
        .join(format!("{}-{}", mc_version, forge_version));
    dir.join(format!("{}-client.jar", base)).exists()
        && dir.join(format!("{}-universal.jar", base)).exists()
}

/// Ищет profile JSON, установленный Forge-инсталлером в cache/versions/.
/// Установщик кладёт файл `1.20.1-forge-47.4.23.json`, а не `1.20.1-47.4.23.json`,
/// поэтому проверяем оба варианта имени и запасной вариант — любой JSON в папке.
fn find_installed_forge_profile(mc_version: &str, forge_version: &str) -> Option<Value> {
    find_installed_forge_profile_in(&versions_dir(), mc_version, forge_version)
}

fn find_installed_forge_profile_in(
    versions_root: &Path,
    mc_version: &str,
    forge_version: &str,
) -> Option<Value> {
    let wanted = format!("{}-{}", mc_version, forge_version);
    let profile_name = format!("{}-forge-{}", mc_version, forge_version);
    let dirs = fs::read_dir(versions_root).ok()?;
    for entry in dirs.flatten() {
        let dir = entry.path();
        if !dir.is_dir() {
            continue;
        }
        let n = entry.file_name().to_string_lossy().to_string();
        if !(n == wanted
            || n == profile_name
            || n == forge_version
            || (n.starts_with(mc_version) && n.contains(forge_version)))
        {
            continue;
        }
        let candidates = [
            dir.join("version.json"),
            dir.join(format!("{}.json", profile_name)),
            dir.join(format!("{}.json", wanted)),
            dir.join(format!("{}.json", n)),
            dir.join(format!("{}.json", forge_version)),
        ];
        if let Some(profile) = candidates.iter().find_map(|json| {
            let content = fs::read_to_string(json).ok()?;
            serde_json::from_str::<Value>(&content).ok()
        }) {
            return Some(profile);
        }
        if let Ok(files) = fs::read_dir(&dir) {
            for file in files.flatten() {
                if file.path().extension().and_then(|e| e.to_str()) != Some("json") {
                    continue;
                }
                if let Ok(content) = fs::read_to_string(file.path()) {
                    if let Ok(profile) = serde_json::from_str::<Value>(&content) {
                        return Some(profile);
                    }
                }
            }
        }
    }
    None
}

/// Дополнительные jar-ы (client/srg/extra/universal) из libraries профиля Forge.
fn forge_artifact_jars(profile: &Value) -> Vec<PathBuf> {
    let libs = profile
        .get("libraries")
        .and_then(|l| l.as_array())
        .cloned()
        .unwrap_or_default();
    forge_artifact_jars_from_libs(&libs)
}

fn forge_artifact_jars_from_libs(libs: &[Value]) -> Vec<PathBuf> {
    let mut jars = Vec::new();
    for lib in libs {
        let name = lib.get("name").and_then(|n| n.as_str()).unwrap_or("");
        let parts: Vec<&str> = name.split(':').collect();
        if parts.len() == 4
            && (parts[0] == "net.minecraftforge" || parts[0] == "net.minecraft")
            && matches!(parts[3], "client" | "universal" | "srg" | "extra")
        {
            let p = libraries_dir().join(maven_path(name));
            if p.exists() {
                jars.push(p);
            }
        }
    }
    jars
}

/// Резервный поиск артефактов по факту на диске, без данных профиля.
fn probe_forge_artifacts(mc_version: &str, forge_version: &str) -> Vec<PathBuf> {
    let mut jars = Vec::new();
    let client_dir = libraries_dir().join("net").join("minecraft").join("client");
    if let Ok(entries) = fs::read_dir(&client_dir) {
        for vdir in entries.flatten() {
            if let Ok(files) = fs::read_dir(vdir.path()) {
                for f in files.flatten() {
                    let name = f.file_name().to_string_lossy().to_string();
                    if name.ends_with("-srg.jar") || name.ends_with("-extra.jar") {
                        jars.push(f.path());
                    }
                }
            }
        }
    }
    let forge_dir = libraries_dir()
        .join("net")
        .join("minecraftforge")
        .join("forge")
        .join(format!("{}-{}", mc_version, forge_version));
    if let Ok(files) = fs::read_dir(&forge_dir) {
        for f in files.flatten() {
            let name = f.file_name().to_string_lossy().to_string();
            if name.ends_with("-client.jar") || name.ends_with("-universal.jar") {
                jars.push(f.path());
            }
        }
    }
    jars
}

/// Подстановка JVM-плейсхолдеров из профиля версии (общая для Forge и Fabric).
fn substitute_jvm_args(
    profile: &Value,
    natives_dir: &Path,
    mc_version: &str,
    cp_str: &str,
) -> Vec<String> {
    let sep = if cfg!(windows) { ";" } else { ":" };
    let lib_dir_n = libraries_dir().to_string_lossy().replace('\\', "/");
    let mut out = Vec::new();
    if let Some(jvm) = profile
        .get("arguments")
        .and_then(|a| a.get("jvm"))
        .and_then(|j| j.as_array())
    {
        for arg in jvm {
            if let Some(a) = arg.as_str() {
                let mut a = a
                    .replace(
                        "${natives_directory}",
                        &natives_dir.to_string_lossy().replace('\\', "/"),
                    )
                    .replace("${library_directory}", &lib_dir_n)
                    .replace("${version_name}", mc_version)
                    .replace("${classpath_separator}", sep);
                if a.contains("${classpath}") {
                    a = a.replace("${classpath}", cp_str);
                }
                if !a.contains("${") {
                    out.push(a);
                }
            }
        }
    }
    out
}

/// Игровые аргументы из профиля версии + обязательный набор (общая для Forge/Fabric).
#[allow(clippy::too_many_arguments)]
fn substitute_game_args(
    profile: &Value,
    username: &str,
    mc_version: &str,
    game_dir_str: &str,
    assets_root: &str,
    asset_index_id: &str,
    uuid: &str,
    access_token: &str,
) -> Vec<String> {
    let mut game_args = Vec::new();
    if let Some(game) = profile
        .get("arguments")
        .and_then(|a| a.get("game"))
        .and_then(|g| g.as_array())
    {
        for arg in game {
            if let Some(a) = arg.as_str() {
                if let Some(sub) = sub_game_arg(
                    a,
                    username,
                    mc_version,
                    game_dir_str,
                    assets_root,
                    asset_index_id,
                    uuid,
                    access_token,
                ) {
                    game_args.push(sub);
                }
            }
        }
    }

    game_args.push("--username".to_string());
    game_args.push(username.to_string());
    game_args.push("--version".to_string());
    game_args.push(mc_version.to_string());
    game_args.push("--gameDir".to_string());
    game_args.push(game_dir_str.to_string());
    game_args.push("--assetsDir".to_string());
    game_args.push(assets_root.to_string());
    game_args.push("--assetIndex".to_string());
    game_args.push(asset_index_id.to_string());
    game_args.push("--uuid".to_string());
    game_args.push(uuid.to_string());
    game_args.push("--accessToken".to_string());
    game_args.push(access_token.to_string());
    game_args.push("--userType".to_string());
    game_args.push("mojang".to_string());
    game_args.push("--versionType".to_string());
    game_args.push("release".to_string());

    game_args
}

async fn prepare_forge_launch(
    ctx: &LaunchCtx,
    mc_json: &Value,
    mc_version: &str,
    forge_version: &str,
    instance_dir: &Path,
    username: &str,
    uuid: &str,
    access_token: &str,
    java: &str,
    patches: &[PackPatch],
) -> Result<LaunchInfo, String> {
    let common = download_common_launch(ctx, mc_json, mc_version).await?;

    // Инсталлятор Forge запускается только если профиль ещё не установлен
    // (или не хватает сгенерированных им client/universal jar). Повторный
    // запуск java-инсталлятора на каждом старте — это десятки секунд.
    let forge_installed = find_installed_forge_profile(mc_version, forge_version).is_some()
        && forge_generated_jars_ready(mc_version, forge_version);
    if forge_installed {
        ctx.mark(STEP_FORGE_INSTALLER, "done");
        ctx.emit("Forge уже установлен".to_string(), 50, None);
    } else {
        run_forge_installer(ctx, mc_version, forge_version, java, STEP_FORGE_INSTALLER, 35, 50).await?;
    }

    // Приоритет — профиль, установленный инсталлером (полные libraries с
    // classifier'ами); фолбэк — version.json изнутри инсталлера.
    let forge_info = match find_installed_forge_profile(mc_version, forge_version) {
        Some(v) => v,
        None => get_forge_version_info(ctx, mc_version, forge_version).await?,
    };
    let forge_libs: Vec<Value> = forge_info
        .get("libraries")
        .and_then(|l| l.as_array())
        .cloned()
        .unwrap_or_default();
    let forge_lib_paths = download_libraries(ctx, &forge_libs, STEP_FORGE_LIBS, 50, 70).await?;

    let all_libs = merge_libs(&common.mc_libs, &forge_libs);
    let (natives_dir, asset_index_id) =
        finish_common_launch(ctx, &common, &all_libs, mc_version).await?;

    let mc_dir = instance_dir.join("minecraft");
    let game_dir = if mc_dir.exists() { mc_dir } else { instance_dir.to_path_buf() };

    // Дополнения сборки применяются после Forge-установщика, поверх minecraft.
    apply_pack_patches(ctx, instance_dir, &game_dir, patches, STEP_PATCHES).await?;

    let main_class = forge_info
        .get("mainClass")
        .and_then(|m| m.as_str())
        .unwrap_or("cpw.mods.bootstraplauncher.BootstrapLauncher")
        .to_string();

    let sep = if cfg!(windows) { ";" } else { ":" };

    let mut all_jars = Vec::new();
    all_jars.extend(common.mc_lib_paths);
    all_jars.extend(forge_lib_paths);

    // Дополнительные jar-ы: из libraries профиля, иначе по факту на диске
    let mut artifacts = forge_artifact_jars(&forge_info);
    if artifacts.is_empty() {
        artifacts = probe_forge_artifacts(mc_version, forge_version);
    }
    all_jars.extend(artifacts);

    let cp_str = all_jars
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<String>>()
        .join(sep);

    let classpath_file = launcher_dir().join("cache").join("classpath.txt");
    if let Some(parent) = classpath_file.parent() {
        ensure_dir(parent);
    }
    let _ = fs::write(
        &classpath_file,
        all_jars
            .iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect::<Vec<String>>()
            .join("\r\n"),
    );

    let mut jvm_args = Vec::new();
    jvm_args.push(format!(
        "-DlegacyClassPath.file={}",
        classpath_file.to_string_lossy().replace('\\', "/")
    ));
    jvm_args.push(format!(
        "-Djava.library.path={}",
        natives_dir.to_string_lossy().replace('\\', "/")
    ));

    let mut substituted = substitute_jvm_args(&forge_info, &natives_dir, mc_version, &cp_str);
    for a in substituted.drain(..) {
        // ModLauncher требует исключить доп. jar-ы из собственного classpath-патча
        let mut a = a;
        if a.starts_with("-DignoreList=") {
            a.push_str(",client-,srg,extra,universal");
        }
        jvm_args.push(a);
    }

    let assets_root = assets_dir().to_string_lossy().replace('\\', "/");
    let game_dir_str = game_dir.to_string_lossy().replace('\\', "/");
    let game_args = substitute_game_args(
        &forge_info,
        username,
        mc_version,
        &game_dir_str,
        &assets_root,
        &asset_index_id,
        uuid,
        access_token,
    );

    ctx.emit("Запуск...".to_string(), 98, None);

    Ok(LaunchInfo {
        main_class,
        jvm_args,
        game_args,
        game_dir,
    })
}

/// Профиль Fabric с meta.fabricmc.net: mainClass, libraries, arguments.
/// loader_version может быть алиасом "latest".
async fn get_fabric_profile(
    ctx: &LaunchCtx,
    mc_version: &str,
    loader_version: &str,
) -> Result<Value, String> {
    ctx.mark(STEP_FORGE_INSTALLER, "active");
    ctx.emit("Загрузка Fabric профиля...".to_string(), 35, Some(true));
    let url = format!(
        "{}/v2/versions/loader/{}/{}/profile/json",
        FABRIC_META, mc_version, loader_version
    );
    let profile = fetch_json(&url).await.map_err(|e| {
        format!("Не удалось получить Fabric профиль ({} {}): {}", mc_version, loader_version, e)
    })?;
    ctx.mark(STEP_FORGE_INSTALLER, "done");
    ctx.emit("Fabric профиль загружен".to_string(), 50, None);
    Ok(profile)
}

async fn prepare_fabric_launch(
    ctx: &LaunchCtx,
    mc_json: &Value,
    mc_version: &str,
    loader_version: &str,
    instance_dir: &Path,
    username: &str,
    uuid: &str,
    access_token: &str,
    patches: &[PackPatch],
) -> Result<LaunchInfo, String> {
    let common = download_common_launch(ctx, mc_json, mc_version).await?;

    let fabric_profile = get_fabric_profile(ctx, mc_version, loader_version).await?;
    let fabric_libs: Vec<Value> = fabric_profile
        .get("libraries")
        .and_then(|l| l.as_array())
        .cloned()
        .unwrap_or_default();
    let fabric_lib_paths = download_libraries(ctx, &fabric_libs, STEP_FORGE_LIBS, 50, 70).await?;

    let all_libs = merge_libs(&common.mc_libs, &fabric_libs);
    let (natives_dir, asset_index_id) =
        finish_common_launch(ctx, &common, &all_libs, mc_version).await?;

    let mc_dir = instance_dir.join("minecraft");
    let game_dir = if mc_dir.exists() { mc_dir } else { instance_dir.to_path_buf() };

    apply_pack_patches(ctx, instance_dir, &game_dir, patches, STEP_PATCHES).await?;

    let main_class = fabric_profile
        .get("mainClass")
        .and_then(|m| m.as_str())
        .unwrap_or("net.fabricmc.loader.impl.launch.knot.KnotClient")
        .to_string();

    let sep = if cfg!(windows) { ";" } else { ":" };

    // Fabric не использует BootstrapLauncher: обычный -cp,
    // клиент-jar обязан быть в classpath
    let mut all_jars = Vec::new();
    all_jars.push(common.client_jar.clone());
    all_jars.extend(common.mc_lib_paths);
    all_jars.extend(fabric_lib_paths);

    let cp_str = all_jars
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<String>>()
        .join(sep);

    let mut jvm_args = Vec::new();
    jvm_args.push("-cp".to_string());
    jvm_args.push(cp_str.clone());
    jvm_args.push(format!(
        "-Djava.library.path={}",
        natives_dir.to_string_lossy().replace('\\', "/")
    ));
    jvm_args.extend(substitute_jvm_args(
        &fabric_profile,
        &natives_dir,
        mc_version,
        &cp_str,
    ));

    let assets_root = assets_dir().to_string_lossy().replace('\\', "/");
    let game_dir_str = game_dir.to_string_lossy().replace('\\', "/");
    let game_args = substitute_game_args(
        &fabric_profile,
        username,
        mc_version,
        &game_dir_str,
        &assets_root,
        &asset_index_id,
        uuid,
        access_token,
    );

    ctx.emit("Запуск...".to_string(), 98, None);

    Ok(LaunchInfo {
        main_class,
        jvm_args,
        game_args,
        game_dir,
    })
}

fn scan_forbidden_files(instance_dir: &Path) -> Vec<String> {
    let mut found = Vec::new();
    let targets = [
        (instance_dir.join("minecraft").join("mods"), "мод"),
        (instance_dir.join("minecraft").join("resourcepacks"), "ресурс-пак"),
        (instance_dir.join("mods"), "мод"),
        (instance_dir.join("resourcepacks"), "ресурс-пак"),
    ];
    for (dir, kind) in targets {
        if !dir.exists() {
            continue;
        }
        let Ok(entries) = fs::read_dir(dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if !(name.ends_with(".jar") || name.ends_with(".zip") || name.ends_with(".zip.jar")) {
                continue;
            }
            for kw in FORBIDDEN_KEYWORDS {
                if name.contains(kw) {
                    found.push(format!(
                        "{} ({})",
                        entry.file_name().to_string_lossy(),
                        kind
                    ));
                    break;
                }
            }
        }
    }
    found
}

pub async fn launch_minecraft(app: AppHandle, params: LaunchParams) -> Result<LaunchResult, String> {
    let instance_dir = instances_dir().join(&params.instance_id);
    if !instance_dir.exists() {
        return Err("Instance not installed".to_string());
    }

    let launch_args = params.launch_args.clone().unwrap_or_default();
    let forbidden = scan_forbidden_files(&instance_dir);
    if !forbidden.is_empty() {
        return Err(format!(
            "Обнаружены запрещённые моды/ресурс-паки:\n- {}\nУдалите их для продолжения",
            forbidden.join("\n- ")
        ));
    }

    let versions = resolve_versions(&instance_dir, &params)?;

    let username = params
        .username
        .clone()
        .unwrap_or_else(|| "Player".to_string());
    let access_token = params.access_token.clone().unwrap_or_default();
    let uuid = params
        .uuid
        .clone()
        .unwrap_or_else(|| "00000000-0000-0000-0000-000000000000".to_string());
    let auth_server = AUTH_META_SERVER;

    if access_token.is_empty() || username.is_empty() || uuid.starts_with("00000000-") {
        return Err(
            "Не выполнена авторизация. Войдите в аккаунт в лаунчере.".to_string(),
        );
    }

    let loki_path = ensure_loki(&app)?;

    let ctx = LaunchCtx::new(app.clone(), &step_names(versions.loader));

    // Префетч version-JSON: нужен, чтобы определить требуемую Java до её скачивания
    ctx.mark(STEP_MANIFEST, "active");
    ctx.emit("Загрузка манифеста...".to_string(), 12, None);
    let mc_json = get_version_json(&versions.mc_version).await?;
    ctx.mark(STEP_MANIFEST, "done");
    let java_component = required_java_component(&mc_json);

    let mut java = params.java_path.clone().unwrap_or_default();
    if java.is_empty() {
        // Принудительная установка Java в каталог лаунчера и запуск через неё:
        // системная старая java из PATH не поднимет новые сборки.
        let legacy = is_legacy_component(&java_component);
        let exe = java_executable_with_legacy(&java_component);
        if !java_incomplete(&java_component) && exe.exists() {
            ctx.mark(STEP_JAVA, "done");
            java = exe.to_string_lossy().to_string();
        } else {
            ctx.mark(STEP_JAVA, "active");
            // Сначала рантайм Mojang; при сбое (частая история на «старых» ПК) —
            // единый zip-архив Temurin. Для старых сборок (Java 8) допустима
            // системная java как последний вариант.
            let result = if legacy {
                download_java_runtime(&ctx, &java_component, STEP_JAVA, 2, 10).await
            } else {
                match download_java_runtime(&ctx, &java_component, STEP_JAVA, 2, 10).await {
                    Ok(p) => Ok(p),
                    Err(err) => {
                        eprintln!("[java] mojang runtime failed ({}), switching to archive", err);
                        download_java_archive(&ctx, &java_component, STEP_JAVA, 2, 10).await
                    }
                }
            };
            match result {
                Ok(p) => {
                    ctx.mark(STEP_JAVA, "done");
                    java = p.to_string_lossy().to_string();
                }
                Err(err) => {
                    if legacy {
                        eprintln!("[java] bundled runtime unavailable ({err}), using system java");
                        java = "java".to_string();
                    } else {
                        return Err(format!(
                            "Не удалось установить Java в каталог лаунчера: {}. \
                             Проверьте подключение к интернету и повторите.",
                            err
                        ));
                    }
                }
            }
        }
    }

    let info = match versions.loader {
        Loader::Forge => {
            prepare_forge_launch(
                &ctx,
                &mc_json,
                &versions.mc_version,
                &versions.loader_version,
                &instance_dir,
                &username,
                &uuid,
                &access_token,
                &java,
                &params.patches,
            )
            .await?
        }
        Loader::Fabric => {
            prepare_fabric_launch(
                &ctx,
                &mc_json,
                &versions.mc_version,
                &versions.loader_version,
                &instance_dir,
                &username,
                &uuid,
                &access_token,
                &params.patches,
            )
            .await?
        }
    };

    /*
     * Кастомные аргументы из настроек («Аргументы запуска») — через запятую,
     * например «--get»; внутри сегмента пробелы тоже делят аргументы.
     * JVM-флаги (-X/-D/-XX) уходят в java до main class, остальные — игре.
     */
    let custom_args: Vec<&str> = launch_args
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .flat_map(str::split_whitespace)
        .filter(|&arg| arg != "--git") // Флаг лаунчера, не Minecraft.
        .collect();
    let is_jvm_flag = |a: &str| a.starts_with("-X") || a.starts_with("-D") || a.starts_with("-XX");

    let mut args = vec![
        format!("-Xms{}M", params.min_memory.unwrap_or(1024)),
        format!("-Xmx{}M", params.max_memory.unwrap_or(4096)),
    ];
    args.push("-Dterminal.jline=false".to_string());
    args.push(format!(
        "-javaagent:{loki}={server}",
        loki = loki_path.to_string_lossy().replace('\\', "/"),
        server = auth_server
    ));
    args.extend(custom_args.iter().filter(|a| is_jvm_flag(a)).map(|a| a.to_string()));
    args.extend(info.jvm_args);
    args.push(info.main_class);
    args.extend(info.game_args);
    args.extend(custom_args.iter().filter(|a| !is_jvm_flag(a)).map(|a| a.to_string()));

    ensure_dir(&info.game_dir);
    let mut child = tokio::process::Command::new(&java)
        .args(&args)
        .current_dir(&info.game_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Failed to start Java: {}", e))?;

    let pid = child.id().unwrap_or(0);

    let _ = app.emit("minecraft-started", pid);

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let app_out = app.clone();
    if let Some(out) = stdout {
        tauri::async_runtime::spawn(async move {
            let mut lines = BufReader::new(out).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let _ = app_out.emit("minecraft-output", line);
            }
        });
    }

    let app_err = app.clone();
    if let Some(err) = stderr {
        tauri::async_runtime::spawn(async move {
            let mut lines = BufReader::new(err).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let _ = app_err.emit("minecraft-output", line);
            }
        });
    }

    let done = Arc::new(AtomicBool::new(false));

    let app_wait = app.clone();
    let done_wait = done.clone();
    tauri::async_runtime::spawn(async move {
        let status = child.wait().await;
        let code = status.map(|s| s.code().unwrap_or(-1)).unwrap_or(-1);
        done_wait.store(true, Ordering::Relaxed);
        let _ = app_wait.emit("minecraft-exit", code);
    });

    spawn_log_tailer(app.clone(), done, &info.game_dir, std::time::SystemTime::now());

    Ok(LaunchResult { pid })
}

fn spawn_log_tailer(
    app: AppHandle,
    done: Arc<AtomicBool>,
    game_dir: &Path,
    started: std::time::SystemTime,
) {
    let log_path = game_dir.join("logs").join("latest.log");
    let app_tail = app.clone();
    tauri::async_runtime::spawn(async move {
        let mut pos: u64 = 0;
        let mut buf: Vec<u8> = Vec::new();
        let mut first_pass = true;
        loop {
            let process_done = done.load(Ordering::Relaxed);
            if process_done {
                tokio::time::sleep(Duration::from_millis(400)).await;
            }
            if let Ok(mut f) = std::fs::File::open(&log_path) {
                if let Ok(meta) = f.metadata() {
                    if meta.len() < pos {
                        pos = 0;
                        buf.clear();
                    }
                    if first_pass {
                        first_pass = false;
                        if meta.modified().map(|m| m < started).unwrap_or(false) {
                            pos = meta.len();
                        }
                    }
                }
                if f.seek(SeekFrom::Start(pos)).is_ok() {
                    let mut chunk = [0u8; 8192];
                    loop {
                        match f.read(&mut chunk) {
                            Ok(0) => break,
                            Ok(n) => {
                                pos += n as u64;
                                buf.extend_from_slice(&chunk[..n]);
                            }
                            Err(_) => break,
                        }
                    }
                    let mut split = 0usize;
                    for i in 0..buf.len() {
                        if buf[i] == b'\n' {
                            split = i + 1;
                        }
                    }
                    if split > 0 {
                        let raw: Vec<u8> = buf.drain(..split).collect();
                        for line in raw.split(|&b| b == b'\n') {
                            let s = String::from_utf8_lossy(line)
                                .trim_end_matches('\r')
                                .to_string();
                            if !s.is_empty() {
                                let _ = app_tail.emit("minecraft-output", s);
                            }
                        }
                    }
                }
            }
            if process_done {
                break;
            }
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
    });
}

#[cfg(test)]
mod patch_tests {
    use super::*;

    #[test]
    fn parses_pack_patches_from_launch_params() {
        let params: LaunchParams = serde_json::from_value(serde_json::json!({
            "instanceId": "riv_underforge",
            "patches": [
                { "id": "fix", "url": "https://example.org/fix.zip", "version": "2", "sha1": "abc", "remove": ["mods/old.jar"] },
                { "url": "https://example.org/other.zip" }
            ]
        }))
        .expect("launch params with patches should parse");
        assert_eq!(params.patches.len(), 2);
        assert_eq!(params.patches[0].id, "fix");
        assert_eq!(params.patches[0].remove, vec!["mods/old.jar"]);
        assert_eq!(params.patches[1].url, "https://example.org/other.zip");
    }

    #[test]
    fn patch_remove_path_stays_inside_minecraft() {
        let base = Path::new("C:/game");
        assert_eq!(patch_remove_path(base, "mods\\old.jar"), Some(base.join("mods/old.jar")));
        assert_eq!(patch_remove_path(base, "config/old.toml"), Some(base.join("config/old.toml")));
        assert_eq!(patch_remove_path(base, "../outside.txt"), None);
        assert_eq!(patch_remove_path(base, "C:/Windows/system32/evil.dll"), None);
        assert_eq!(patch_remove_path(base, ""), None);
    }

    #[test]
    fn finds_installed_forge_profile_named_mc_forge_version() {
        let root = std::env::temp_dir().join(format!(
            "riv-forge-profile-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&root);
        let dir = root.join("1.20.1-forge-47.4.23");
        fs::create_dir_all(&dir).unwrap();
        let json = dir.join("1.20.1-forge-47.4.23.json");
        fs::write(&json, r#"{"id":"1.20.1-forge-47.4.23","libraries":[]}"#).unwrap();

        let profile = find_installed_forge_profile_in(&root, "1.20.1", "47.4.23")
            .expect("forge profile should be found by 1.20.1-forge-<ver>.json");
        assert_eq!(profile["id"], "1.20.1-forge-47.4.23");

        let _ = fs::remove_dir_all(&root);
    }
}
