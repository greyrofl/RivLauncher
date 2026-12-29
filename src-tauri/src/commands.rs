use crate::launcher;
use base64::Engine;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};
use tauri_plugin_opener::OpenerExt;
use tokio::io::AsyncWriteExt;
use tokio::time::sleep;

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LauncherSettings {
    #[serde(default)]
    pub nickname: String,
    #[serde(default)]
    pub min_memory: u32,
    #[serde(default)]
    pub max_memory: u32,
    #[serde(default)]
    pub show_console: bool,
    #[serde(default)]
    pub launch_args: String,
    #[serde(default)]
    pub access_token: String,
    #[serde(default)]
    pub client_token: String,
    #[serde(default)]
    pub account_id: String,
    #[serde(default)]
    pub account_name: String,
    /// API-токен Drasl (POST /api/v2/login) — нужен для GET /user,
    /// где лежит дата создания игрока («первый вход на сервер»).
    #[serde(default)]
    pub drasl_api_token: String,
    #[serde(default)]
    pub installed_addons: std::collections::HashMap<String, Vec<String>>,
    #[serde(default)]
    pub hidden_packs: Vec<String>,
    /// Порядок иконок в левом баре (familyKey), задаётся перетаскиванием
    #[serde(default)]
    pub sidebar_order: Vec<String>,
    /// Скрыть разделители между группами серверов в левом баре
    #[serde(default)]
    pub hide_sidebar_divider: bool,
    #[serde(default)]
    pub bg_mode: String,
    #[serde(default)]
    pub accent_color: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent_button_tone: Option<AccentButtonTone>,
    #[serde(default)]
    pub custom_accents: Vec<CustomAccent>,
    #[serde(default)]
    pub installed_versions: std::collections::HashMap<String, String>,
    /// Наиграно в каждой сборке (минуты), считает лаунчер: { packId: минуты }
    #[serde(default)]
    pub playtime_by_pack: std::collections::HashMap<String, u64>,
    #[serde(default)]
    pub minecraft_uuid: String,
    /// true, если settings.json ещё не существует (первый запуск на машине).
    #[serde(default)]
    pub first_launch: bool,
    /// Обучающий тур по лаунчеру пройден (показывается один раз).
    #[serde(default)]
    pub tour_seen: bool,
    /// Разовый тур по скрытию сборок в меню коллекции.
    #[serde(default)]
    pub packs_tour_seen: bool,
    /// Каталог установленных сборок. Пусто — `%APPDATA%\.riv_launcher\instances`.
    #[serde(default)]
    pub instances_dir: String,
    /// Стартовое скрытие всех сборок, кроме последней, уже применено.
    #[serde(default)]
    pub default_hidden_applied: bool,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "lowercase")]
pub enum AccentButtonTone {
    White,
    Black,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CustomAccent {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub rgb: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub button_tone: Option<AccentButtonTone>,
}

#[cfg(test)]
mod accent_settings_tests {
    use super::LauncherSettings;
    use serde_json::{from_value, json, to_value};

    #[test]
    fn loads_saved_accents_without_an_explicit_button_tone() {
        let saved = json!({
            "accentColor": "12 34 56",
            "customAccents": [{ "name": "Old", "rgb": "12 34 56" }],
        });
        let settings: LauncherSettings = from_value(saved.clone()).unwrap();
        assert!(settings.accent_button_tone.is_none());
        assert!(settings.custom_accents[0].button_tone.is_none());
        let serialized = to_value(settings).unwrap();
        assert_eq!(serialized["customAccents"], saved["customAccents"]);
        assert!(serialized.get("accentButtonTone").is_none());
    }

    #[test]
    fn round_trips_the_active_tone_and_the_tone_for_each_custom_accent() {
        let saved = json!({
            "accentButtonTone": "white",
            "customAccents": [
                { "name": "Light", "rgb": "12 34 56", "buttonTone": "white" },
                { "name": "Dark", "rgb": "12 34 56", "buttonTone": "black" },
            ],
        });
        let serialized = to_value(from_value::<LauncherSettings>(saved.clone()).unwrap()).unwrap();
        assert_eq!(serialized["accentButtonTone"], saved["accentButtonTone"]);
        assert_eq!(serialized["customAccents"], saved["customAccents"]);
    }
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AuthProfile {
    pub id: String,
    pub name: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthResponse {
    pub access_token: String,
    pub client_token: String,
    #[serde(default)]
    pub selected_profile: Option<AuthProfile>,
    #[serde(default)]
    pub available_profiles: Option<Vec<AuthProfile>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerTextures {
    pub skin_url: Option<String>,
    pub cape_url: Option<String>,
    pub skin_model: Option<String>,
}

#[derive(Deserialize)]
struct SessionProfileProperty {
    name: String,
    value: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionProfileResponse {
    #[serde(default)]
    properties: Vec<SessionProfileProperty>,
}

#[derive(Deserialize)]
struct TextureMetadata {
    #[serde(default)]
    model: Option<String>,
}

#[derive(Deserialize)]
struct TextureEntry {
    url: String,
    #[serde(default)]
    metadata: Option<TextureMetadata>,
}

#[derive(Deserialize)]
#[serde(rename_all = "UPPERCASE")]
struct TexturesMap {
    #[serde(default)]
    skin: Option<TextureEntry>,
    #[serde(default)]
    cape: Option<TextureEntry>,
}

#[derive(Deserialize)]
struct TexturesPayload {
    textures: TexturesMap,
}

/// Таймаут запросов авторизации и аккаунта. Раньше ограничения не было:
/// при перегрузке сервера запрос мог висеть бесконечно, а кнопка «Вход...»
/// оставалась заблокированной.
const AUTH_REQUEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(20);

/// Ошибка сетевого запроса к серверу авторизации. Таймаут формулируем
/// по-своему, чтобы игрок понимал, что произошло, и чтобы фронтенд мог
/// отличить временный сбой от отклонённого токена.
fn auth_network_error(context: &str, e: reqwest::Error) -> String {
    if e.is_timeout() {
        format!("{context}: сервер не ответил вовремя. Попробуйте ещё раз.")
    } else {
        format!("{context}: {e}")
    }
}

async fn auth_error_message(resp: reqwest::Response) -> String {
    if let Ok(json) = resp.json::<Value>().await {
        if let Some(msg) = json.get("errorMessage").and_then(|m| m.as_str()) {
            return msg.to_string();
        }
        if let Some(err) = json.get("error").and_then(|e| e.as_str()) {
            return err.to_string();
        }
    }
    "Ошибка сервера авторизации.".to_string()
}

#[tauri::command]
pub async fn authenticate(
    username: String,
    password: String,
    client_token: Option<String>,
) -> Result<AuthResponse, String> {
    let url = format!("{}/authenticate", launcher::AUTH_API_SERVER);
    let body = serde_json::json!({
        "agent": { "name": "Minecraft", "version": 1 },
        "username": username,
        "password": password,
        "clientToken": client_token.unwrap_or_default(),
        "requestUser": true,
    });
    let resp = launcher::http_client()
        .post(&url)
        .timeout(AUTH_REQUEST_TIMEOUT)
        .json(&body)
        .send()
        .await
        .map_err(|e| auth_network_error("Не удалось подключиться к серверу авторизации", e))?;
    if !resp.status().is_success() {
        return Err(auth_error_message(resp).await);
    }
    resp.json::<AuthResponse>()
        .await
        .map_err(|e| format!("Некорректный ответ сервера авторизации: {}", e))
}

#[tauri::command]
pub async fn refresh_account(
    access_token: String,
    client_token: String,
) -> Result<AuthResponse, String> {
    let url = format!("{}/refresh", launcher::AUTH_API_SERVER);
    let body = serde_json::json!({
        "accessToken": access_token,
        "clientToken": client_token,
    });
    let resp = launcher::http_client()
        .post(&url)
        .timeout(AUTH_REQUEST_TIMEOUT)
        .json(&body)
        .send()
        .await
        .map_err(|e| auth_network_error("Не удалось подключиться к серверу авторизации", e))?;
    if !resp.status().is_success() {
        return Err(auth_error_message(resp).await);
    }
    resp.json::<AuthResponse>()
        .await
        .map_err(|e| format!("Некорректный ответ сервера авторизации: {}", e))
}

async fn upload_texture(
    access_token: &str,
    uuid: &str,
    texture_type: &str,
    model: Option<&str>,
    file_bytes: Vec<u8>,
) -> Result<(), String> {
    let url = format!(
        "{}/api/user/profile/{}/{}",
        launcher::AUTH_META_SERVER,
        uuid,
        texture_type
    );
    let file = reqwest::multipart::Part::bytes(file_bytes)
        .file_name("texture.png")
        .mime_str("image/png")
        .map_err(|e| e.to_string())?;
    let mut form = reqwest::multipart::Form::new().part("file", file);
    if texture_type == "skin" && model == Some("slim") {
        form = form.text("model", "slim");
    }
    let resp = launcher::http_client()
        .put(&url)
        .timeout(AUTH_REQUEST_TIMEOUT)
        .header("Authorization", format!("Bearer {}", access_token))
        .multipart(form)
        .send()
        .await
        .map_err(|e| auth_network_error("Не удалось подключиться к серверу", e))?;
    if !resp.status().is_success() {
        return Err(auth_error_message(resp).await);
    }
    Ok(())
}

#[tauri::command]
pub async fn upload_skin(
    access_token: String,
    uuid: String,
    model: Option<String>,
    file_bytes: Vec<u8>,
) -> Result<(), String> {
    upload_texture(&access_token, &uuid, "skin", model.as_deref(), file_bytes).await
}

#[tauri::command]
pub async fn upload_cape(
    access_token: String,
    uuid: String,
    file_bytes: Vec<u8>,
) -> Result<(), String> {
    upload_texture(&access_token, &uuid, "cape", None, file_bytes).await
}

/// Профиль игрока (session server) с текстурами по полному URL профиля.
/// Путь у authlib-injector (`.../sessionserver/session/minecraft/profile/{uuid}`)
/// и у Mojang (`.../session/minecraft/profile/{uuid}`) разный, поэтому базу
/// сюда не передаём — только готовый адрес.
async fn fetch_textures_from(profile_url: &str) -> Result<PlayerTextures, String> {
    let url = format!("{}?unsigned=false", profile_url);
    let resp = launcher::http_client()
        .get(&url)
        .timeout(AUTH_REQUEST_TIMEOUT)
        .send()
        .await
        .map_err(|e| auth_network_error("Не удалось подключиться к серверу скинов", e))?;
    if !resp.status().is_success() {
        return Err(auth_error_message(resp).await);
    }
    let profile: SessionProfileResponse = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ сервера скинов: {}", e))?;

    let textures_value = profile
        .properties
        .iter()
        .find(|p| p.name == "textures")
        .map(|p| p.value.as_str());

    let Some(textures_value) = textures_value else {
        return Ok(PlayerTextures {
            skin_url: None,
            cape_url: None,
            skin_model: None,
        });
    };

    let decoded = base64::engine::general_purpose::STANDARD
        .decode(textures_value)
        .map_err(|e| format!("Некорректные данные текстур: {}", e))?;
    let payload: TexturesPayload = serde_json::from_slice(&decoded)
        .map_err(|e| format!("Некорректные данные текстур: {}", e))?;

    Ok(PlayerTextures {
        skin_url: payload.textures.skin.as_ref().map(|t| t.url.clone()),
        cape_url: payload.textures.cape.as_ref().map(|t| t.url.clone()),
        skin_model: payload
            .textures
            .skin
            .as_ref()
            .and_then(|t| t.metadata.as_ref())
            .and_then(|m| m.model.clone()),
    })
}

#[tauri::command]
pub async fn fetch_player_textures(uuid: String) -> Result<PlayerTextures, String> {
    let url = format!(
        "{}/sessionserver/session/minecraft/profile/{}",
        launcher::AUTH_META_SERVER,
        uuid
    );
    fetch_textures_from(&url).await
}

/// Загружает скин игрока с наших серверов в локальную папку и конфиг Quick Skin.
/// `force = true` — после установки/обновления сборки ставим скин по умолчанию;
/// `force = false` — при запуске только если активный скин ещё не выбран.
#[tauri::command]
pub async fn apply_quickskin_skin(
    instance_id: String,
    uuid: String,
    force: bool,
) -> Result<bool, String> {
    let instance_dir = launcher::instances_dir().join(&instance_id);
    if !instance_dir.exists() {
        return Err("Сборка не установлена".to_string());
    }
    let game_dir = launcher::instance_game_dir(&instance_id);

    let mods_dir = game_dir.join("mods");
    let has_quickskin = fs::read_dir(&mods_dir)
        .map(|entries| {
            entries.flatten().any(|entry| {
                let name = entry.file_name().to_string_lossy().to_lowercase();
                name.ends_with(".jar")
                    && (name.contains("quickskin")
                        || name.contains("quick skin")
                        || name.contains("quick_skin"))
            })
        })
        .unwrap_or(false);
    if !has_quickskin {
        return Ok(false);
    }

    let config_path = game_dir.join("config").join("quickskin-client.json");
    let existing: serde_json::Map<String, Value> = fs::read_to_string(&config_path)
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .and_then(|value| value.as_object().cloned())
        .unwrap_or_default();

    if !force {
        let has_active = existing
            .get("activeSkinHash")
            .and_then(|v| v.as_str())
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        if has_active {
            return Ok(false);
        }
    }

    let uuid = uuid.trim();
    if uuid.is_empty() {
        return Ok(false);
    }
    let profile_url = format!(
        "{}/sessionserver/session/minecraft/profile/{}",
        launcher::AUTH_META_SERVER,
        uuid
    );
    let textures = fetch_textures_from(&profile_url).await?;
    let Some(skin_url) = textures.skin_url else {
        return Ok(false);
    };
    if !(skin_url.starts_with("https://") || skin_url.starts_with("http://")) {
        return Ok(false);
    }

    let resp = launcher::http_client()
        .get(&skin_url)
        .timeout(AUTH_REQUEST_TIMEOUT)
        .send()
        .await
        .map_err(|e| auth_network_error("Не удалось скачать скин с сервера", e))?;
    if !resp.status().is_success() {
        return Err(format!("Сервер скинов ответил {}", resp.status().as_u16()));
    }
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    if bytes.is_empty() {
        return Ok(false);
    }
    let hash = {
        use sha1::{Digest, Sha1};
        format!("{:x}", Sha1::digest(&bytes))
    };

    let skins_dir = game_dir.join("quickskin").join("uploads").join("skins");
    fs::create_dir_all(&skins_dir).map_err(|e| e.to_string())?;
    fs::write(skins_dir.join("RivCraft.png"), &bytes).map_err(|e| e.to_string())?;

    let mut config = existing;
    config.insert("activeSkinHash".to_string(), Value::String(hash));
    if !config.contains_key("activeModelType") {
        config.insert(
            "activeModelType".to_string(),
            Value::String("auto".to_string()),
        );
    }
    // Скин используется как активный по умолчанию, но если мод уже выбрал
    // пользовательский скин, повторный запуск его не перезапишет (force = false).
    if let Some(parent) = config_path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(
        &config_path,
        serde_json::to_string_pretty(&Value::Object(config)).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    Ok(true)
}

/// UUID официального (Mojang) аккаунта по нику: одно обращение к одному эндпоинту.
/// `Ok(None)` — такого ника в официальном лаунчере нет.
async fn lookup_mojang_id(url: &str) -> Result<Option<String>, String> {
    let resp = launcher::http_client()
        .get(url)
        .timeout(AUTH_REQUEST_TIMEOUT)
        .send()
        .await
        .map_err(|e| auth_network_error("Не удалось подключиться к Mojang", e))?;
    let status = resp.status().as_u16();
    if status == 204 || status == 404 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("Mojang ответил кодом {}", status));
    }
    let value: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ Mojang: {}", e))?;
    Ok(value
        .get("id")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string()))
}

/// UUID официального (Mojang) аккаунта по нику.
/// Сначала актуальный api.minecraftservices.com, затем старый api.mojang.com:
/// если один из них недоступен или ограничен по частоте, пробуем второй.
async fn mojang_profile_id(nickname: &str) -> Result<String, String> {
    let nickname = nickname.trim();
    let candidates = [
        format!(
            "https://api.minecraftservices.com/minecraft/profile/lookup/name/{}",
            nickname
        ),
        format!(
            "https://api.mojang.com/users/profiles/minecraft/{}",
            nickname
        ),
    ];
    let mut last_error = "Не удалось узнать UUID игрока в Mojang".to_string();
    for url in candidates {
        match lookup_mojang_id(&url).await {
            Ok(Some(id)) => return Ok(id),
            Ok(None) => {
                return Err("В официальном лаунчере нет аккаунта с таким ником".to_string())
            }
            Err(e) => last_error = e,
        }
    }
    Err(last_error)
}

/// Скопировать скин из официального (лицензионного) аккаунта по нику.
///
/// Лаунчер сам находит игрока в Mojang, скачивает его скин (вместе с типом
/// модели — classic/slim) и загружает его в аккаунт лаунчера.
#[tauri::command]
pub async fn import_official_skin(
    access_token: String,
    uuid: String,
    nickname: String,
) -> Result<String, String> {
    let nickname = nickname.trim();
    if nickname.is_empty() {
        return Err("Укажите ник игрока".to_string());
    }
    let profile_id = mojang_profile_id(nickname).await?;
    // У Mojang session-сервер без префикса /sessionserver (он есть только у
    // authlib-injector) — раньше сюда уходил неверный путь и приходил 404,
    // который показывался как «Ошибка сервера авторизации».
    let profile_url = format!(
        "https://sessionserver.mojang.com/session/minecraft/profile/{}",
        profile_id
    );
    let textures = fetch_textures_from(&profile_url).await?;
    let skin_url = textures
        .skin_url
        .ok_or_else(|| format!("У аккаунта {} нет скина", nickname))?;
    let bytes = launcher::http_client()
        .get(&skin_url)
        .timeout(AUTH_REQUEST_TIMEOUT)
        .send()
        .await
        .map_err(|e| auth_network_error("Не удалось скачать скин", e))?
        .bytes()
        .await
        .map_err(|e| format!("Не удалось прочитать скин: {}", e))?
        .to_vec();
    let model = textures
        .skin_model
        .unwrap_or_else(|| "classic".to_string());
    upload_texture(&access_token, &uuid, "skin", Some(model.as_str()), bytes).await?;
    Ok(model)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstanceInfo {
    pub installed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

#[tauri::command]
pub async fn fetch_config(url: String) -> Result<Value, String> {
    launcher::fetch_json_public(&url).await
}

/// Переводит UUID между формами «с дефисами» и «без дефисов».
/// Возвращает None, если это вообще не похоже на UUID.
fn alternate_uuid(uuid: &str) -> Option<String> {
    let hex: String = uuid.chars().filter(|c| *c != '-').collect();
    if hex.len() != 32 || !hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    if uuid.contains('-') {
        Some(hex)
    } else {
        Some(format!(
            "{}-{}-{}-{}-{}",
            &hex[0..8],
            &hex[8..12],
            &hex[12..16],
            &hex[16..20],
            &hex[20..32]
        ))
    }
}

/// Баланс рив коинов.
///
/// Эндпоинт публичный — токен не нужен (на неизвестный UUID он отвечает
/// «User not found», а не 401). Тело ответа читаем как текст: формат не
/// зафиксирован, поэтому сюда одинаково годятся и число, и JSON-объект —
/// разбирает его уже фронтенд.
#[tauri::command]
pub async fn fetch_riv_coins(uuid: String, api_token: Option<String>) -> Result<Value, String> {
    let uuid = uuid.trim();
    if uuid.is_empty() {
        return Err("UUID аккаунта неизвестен".to_string());
    }

    // Профиль отдаёт UUID без дефисов, а Drasl может ждать его с дефисами
    // (или наоборот) — иначе получаем «User not found». Пробуем оба написания.
    let mut candidates = vec![uuid.to_string()];
    if let Some(alt) = alternate_uuid(uuid) {
        if alt != uuid {
            candidates.push(alt);
        }
    }

    let mut last_error = "Сервер не ответил".to_string();

    for candidate in candidates {
        let url = format!(
            "{}/api/v2/users/{}/balance",
            launcher::DRASL_API_SERVER, candidate
        );
        let mut req = launcher::http_client()
            .get(&url)
            .timeout(AUTH_REQUEST_TIMEOUT);
        if let Some(ref token) = api_token {
            if !token.trim().is_empty() {
                req = req.header("Authorization", format!("Bearer {}", token.trim()));
            }
        }
        let resp = req
            .send()
            .await
            .map_err(|e| auth_network_error("Не удалось подключиться к серверу баланса", e))?;

        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();

        if status.is_success() {
            return Ok(serde_json::from_str::<Value>(&body)
                .unwrap_or_else(|_| Value::String(body.trim().to_string())));
        }

        // 404 = пользователь не найден в системе баланса → считаем баланс 0
        if status.as_u16() == 404 {
            return Ok(serde_json::json!(0));
        }

        let detail = body.trim();
        last_error = if detail.is_empty() {
            format!("Сервер баланса ответил {}", status.as_u16())
        } else {
            format!("Сервер баланса ответил {}: {}", status.as_u16(), detail)
        };
    }

    Err(last_error)
}

/// Вход в Drasl API теми же логином и паролем, что и в лаунчер.
///
/// Minecraft-accessToken из authenticate для API не годится — Drasl выдаёт
/// отдельный токен. Ответ целиком: { apiToken, user } — user уже содержит
/// players[].createdAt, поэтому первый вход известен сразу после логина.
#[tauri::command]
pub async fn drasl_login(username: String, password: String) -> Result<Value, String> {
    let url = format!("{}/api/v2/login", launcher::DRASL_API_SERVER);
    let body = serde_json::json!({ "username": username, "password": password });
    let resp = launcher::http_client()
        .post(&url)
        .timeout(AUTH_REQUEST_TIMEOUT)
        .json(&body)
        .send()
        .await
        .map_err(|e| auth_network_error("Не удалось подключиться к серверу Drasl", e))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("Drasl API ответил {}: {}", status.as_u16(), text.trim()));
    }
    serde_json::from_str::<Value>(&text)
        .map_err(|e| format!("Некорректный ответ Drasl API: {}", e))
}

/// Свежие данные аккаунта из GET /api/v2/user (Bearer-токен из drasl_login).
#[tauri::command]
pub async fn fetch_account_stats(api_token: String) -> Result<Value, String> {
    let token = api_token.trim();
    if token.is_empty() {
        return Err("Drasl API-токен неизвестен".to_string());
    }
    let url = format!("{}/api/v2/user", launcher::DRASL_API_SERVER);
    let resp = launcher::http_client()
        .get(&url)
        .timeout(AUTH_REQUEST_TIMEOUT)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| auth_network_error("Не удалось подключиться к серверу Drasl", e))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(format!("Drasl API ответил {}: {}", status.as_u16(), text.trim()));
    }
    serde_json::from_str::<Value>(&text)
        .map_err(|e| format!("Некорректный ответ Drasl API: {}", e))
}

#[tauri::command]
pub async fn fetch_play_time(api_token: String, uuid: String) -> Result<Value, String> {
    let token = api_token.trim();
    if token.is_empty() {
        return Err("Drasl API-токен неизвестен".to_string());
    }
    let uuid = uuid.trim();
    if uuid.is_empty() {
        return Err("UUID аккаунта неизвестен".to_string());
    }
    let url = format!("{}/api/v2/users/{}/play-time", launcher::DRASL_API_SERVER, uuid);
    let resp = launcher::http_client()
        .get(&url)
        .timeout(AUTH_REQUEST_TIMEOUT)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| auth_network_error("Не удалось подключиться к серверу", e))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if status.as_u16() == 404 {
        return Ok(serde_json::json!(0));
    }
    if !status.is_success() {
        return Err(format!("Сервер ответил {}: {}", status.as_u16(), text.trim()));
    }
    serde_json::from_str::<Value>(&text)
        .map_err(|e| format!("Некорректный ответ: {}", e))
}

/// Управление активной загрузкой: пауза и отмена по пути временного файла.
#[derive(Default, Clone, Copy)]
struct DownloadControl {
    paused: bool,
    cancel: bool,
}

fn download_controls() -> &'static Mutex<HashMap<String, DownloadControl>> {
    static CONTROLS: OnceLock<Mutex<HashMap<String, DownloadControl>>> = OnceLock::new();
    CONTROLS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn download_state(path: &str) -> DownloadControl {
    download_controls()
        .lock()
        .ok()
        .and_then(|map| map.get(path).copied())
        .unwrap_or_default()
}

#[tauri::command]
pub fn toggle_download_pause(dest_path: String) -> bool {
    let mut map = download_controls().lock().unwrap();
    let state = map.entry(dest_path).or_default();
    state.paused = !state.paused;
    state.paused
}

#[tauri::command]
pub fn cancel_download(dest_path: String) {
    let mut map = download_controls().lock().unwrap();
    let state = map.entry(dest_path).or_default();
    state.cancel = true;
    state.paused = false;
}

pub const DOWNLOAD_CANCELLED: &str = "DOWNLOAD_CANCELLED";

/// Текущий и новый каталоги сборок.
#[tauri::command]
pub fn get_instances_dir() -> String {
    launcher::instances_dir().to_string_lossy().to_string()
}

fn move_dir_recursive(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let source = entry.path();
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            move_dir_recursive(&source, &target)?;
            fs::remove_dir(&source)?;
        } else {
            match fs::rename(&source, &target) {
                Ok(()) => {}
                Err(_) => {
                    fs::copy(&source, &target)?;
                    fs::remove_file(&source)?;
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn set_instances_dir(new_path: String) -> Result<String, String> {
    let raw = new_path.trim();
    if raw.is_empty() {
        return Err("Укажите путь к папке сборок".to_string());
    }
    let target = PathBuf::from(raw);
    let target = if target.is_absolute() {
        target
    } else {
        launcher::launcher_dir().join(target)
    };
    fs::create_dir_all(&target).map_err(|e| e.to_string())?;

    let current = launcher::instances_dir();
    if target.starts_with(&current) || current.starts_with(&target) {
        return Err("Новая папка не должна быть внутри текущей или содержать её".to_string());
    }
    if current != target {
        if current.exists() {
            move_dir_recursive(&current, &target).map_err(|e| e.to_string())?;
            let _ = fs::remove_dir(&current);
        }
        let settings_path = launcher::launcher_dir().join("settings.json");
        let mut settings: Value = fs::read_to_string(&settings_path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(|| serde_json::json!({}));
        settings["instancesDir"] = serde_json::json!(target.to_string_lossy());
        fs::write(&settings_path, serde_json::to_string_pretty(&settings).unwrap_or_default())
            .map_err(|e| e.to_string())?;
    }
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
pub fn open_path(app: AppHandle, path: String) -> Result<(), String> {
    app.opener()
        .open_path(&path, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn download_file(
    app: AppHandle,
    url: String,
    dest_path: String,
) -> Result<String, String> {
    let dest = PathBuf::from(&dest_path);
    if let Some(parent) = dest.parent() {
        launcher::ensure_dir(parent);
    }

    let resp = launcher::http_client()
        .get(&url)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {} {}", resp.status(), resp.status().canonical_reason().unwrap_or("")));
    }

    let total = resp.content_length().unwrap_or(0);
    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();
    let mut out = tokio::fs::File::create(&dest)
        .await
        .map_err(|e| e.to_string())?;

    let start = std::time::Instant::now();
    let mut last_time = start;
    let mut last_bytes: u64 = 0;
    // Последняя измеренная скорость/ETA. Живут вне итерации: если между
    // выборками прошло < 0.2 c, шлём прежнее значение, а не null — иначе
    // скорость мигала и пропадала в интерфейсе.
    let mut speed: Option<u64> = None;
    let mut eta: Option<u64> = None;

    loop {
        let state = download_state(&dest_path);
        if state.cancel {
            drop(out);
            let _ = fs::remove_file(&dest);
            download_controls().lock().unwrap().remove(&dest_path);
            return Err(DOWNLOAD_CANCELLED.to_string());
        }
        if state.paused {
            sleep(std::time::Duration::from_millis(100)).await;
            continue;
        }
        let Some(chunk) = stream.next().await else { break };
        let chunk = chunk.map_err(|e| e.to_string())?;
        downloaded += chunk.len() as u64;
        out.write_all(&chunk).await.map_err(|e| e.to_string())?;
        if total > 0 {
            let percent = ((downloaded as f64 / total as f64) * 100.0).round() as u32;
            let now = std::time::Instant::now();
            let dt = now.duration_since(last_time).as_secs_f64();
            if dt >= 0.2 {
                let db = downloaded.saturating_sub(last_bytes) as f64;
                if db > 0.0 && dt > 0.0 {
                    let sp = (db / dt) as u64;
                    speed = Some(sp);
                    if sp > 0 {
                        eta = Some((total.saturating_sub(downloaded) / sp) as u64);
                    }
                }
                last_time = now;
                last_bytes = downloaded;
            }
            let _ = app.emit(
                "download-progress",
                serde_json::json!({
                    "bytes": downloaded,
                    "total": total,
                    "percent": percent,
                    "speed": speed,
                    "eta": eta,
                    "steps": [
                        {
                            "name": "Загрузка сборки",
                            "status": "active",
                            "percent": percent,
                        }
                    ],
                }),
            );
        }
    }
    out.flush().await.map_err(|e| e.to_string())?;
    download_controls().lock().unwrap().remove(&dest_path);

    Ok(dest_path)
}

/// Кэш видеофонов: %APPDATA%\.riv_launcher\video_cache. Видео качается
/// один раз — смена режима «баннер/видео» и перезапуск лаунчера читают диск.
fn video_cache_dir() -> PathBuf {
    launcher::launcher_dir().join("video_cache")
}

/// Имя файла в кэше: FNV-1a-хеш URL + расширение из ссылки.
fn video_cache_name(url: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in url.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    let ext = url
        .split('?')
        .next()
        .unwrap_or("")
        .rsplit('.')
        .next()
        .filter(|e| e.len() <= 5 && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .unwrap_or("mp4");
    format!("{:016x}.{}", hash, ext)
}

/// Метаданные скачанного видео — для фоновой проверки свежести кэша.
/// ETag надёжнее Content-Length: его отдают почти все CDN, а у HEAD-ответов
/// Content-Length часто отсутствует (из-за этого кэш считался просроченным
/// и видео перекачивалось на каждом запуске).
#[derive(Serialize, Deserialize, Default)]
struct VideoCacheMeta {
    etag: Option<String>,
    len: u64,
}

fn video_cache_meta_path(dest: &Path) -> PathBuf {
    dest.with_extension("json")
}

/// Скачивает видео в кэш: стримит во временный .part и переименовывает —
/// оборванная загрузка не оставит битый файл, который кэш счел бы годным.
async fn download_video(client: &reqwest::Client, url: &str, dest: &Path) -> Result<(), String> {
    let resp = client.get(url).send().await.map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {} {}", resp.status(), resp.status().canonical_reason().unwrap_or("")));
    }
    let etag = resp
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(String::from);
    let len = resp.content_length().unwrap_or(0);

    let tmp = dest.with_extension("part");
    let mut out = tokio::fs::File::create(&tmp).await.map_err(|e| e.to_string())?;
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        out.write_all(&chunk).await.map_err(|e| e.to_string())?;
    }
    out.flush().await.map_err(|e| e.to_string())?;
    drop(out);
    tokio::fs::rename(&tmp, dest).await.map_err(|e| e.to_string())?;

    let meta = VideoCacheMeta { etag, len };
    let _ = fs::write(video_cache_meta_path(dest), serde_json::to_string(&meta).unwrap_or_default());
    Ok(())
}

/// Фоновая проверка свежести: видео могли перезалить по той же ссылке.
/// Отличие ETag (или размера, если ETag нет) → перекачиваем и сообщаем фронту.
async fn revalidate_video(app: AppHandle, client: reqwest::Client, url: String, dest: PathBuf) {
    let Ok(resp) = client.head(&url).send().await else { return };
    if !resp.status().is_success() {
        return; // CDN не отвечает на HEAD — считаем кэш годным
    }
    let meta: VideoCacheMeta = fs::read_to_string(video_cache_meta_path(&dest))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| VideoCacheMeta {
            etag: None,
            len: fs::metadata(&dest).map(|m| m.len()).unwrap_or(0),
        });

    let remote_etag = resp
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(String::from);
    let stale = if let (Some(remote), Some(local)) = (&remote_etag, &meta.etag) {
        remote != local
    } else if let Some(remote) = resp.content_length() {
        remote != meta.len
    } else {
        false // нечем проверить — оставляем кэш
    };

    if stale && download_video(&client, &url, &dest).await.is_ok() {
        let _ = app.emit(
            "video-cache-updated",
            serde_json::json!({ "url": url, "path": dest.to_string_lossy() }),
        );
    }
}

/// Локальный путь к видео: из кэша, докачивая при промахе. Файл отдаётся
/// фронту через asset-protocol (convertFileSrc). При попадании в кэш
/// возвращаем путь мгновенно — свежесть проверяется в фоне, иначе HEAD к
/// медленному CDN задерживал показ видео на несколько секунд при каждом запуске.
#[tauri::command]
pub async fn get_cached_video(app: AppHandle, url: String) -> Result<String, String> {
    let dir = video_cache_dir();
    launcher::ensure_dir(&dir);
    let dest = dir.join(video_cache_name(&url));
    let client = launcher::http_client();

    if dest.exists() {
        tauri::async_runtime::spawn(revalidate_video(app, client, url, dest.clone()));
        return Ok(dest.to_string_lossy().to_string());
    }

    // Холодный кэш — быстрее сети не будет, качаем здесь же
    download_video(&client, &url, &dest).await?;
    Ok(dest.to_string_lossy().to_string())
}

/// Предзагрузка всех картинок конфига: логотипы, иконки, баннеры и баннеры аддонов.
/// Видео кэшируется отдельно через get_cached_video — здесь его нет, чтобы не качать
/// один и тот же файл дважды.
fn asset_cache_dir() -> PathBuf {
    launcher::launcher_dir().join("asset_cache")
}

/// Имя файла в кэше: FNV-1a хеш URL + расширение из ссылки.
fn asset_cache_name(url: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in url.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    let ext = url
        .split('?')
        .next()
        .unwrap_or("")
        .rsplit('.')
        .next()
        .filter(|e| {
            !e.is_empty() && e.len() <= 5 && e.chars().all(|c| c.is_ascii_alphanumeric())
        })
        .unwrap_or("bin");
    format!("{:016x}.{}", hash, ext)
}

#[derive(Serialize, Deserialize, Default)]
struct AssetCacheMeta {
    etag: Option<String>,
    len: u64,
}

fn asset_cache_meta_path(dest: &Path) -> PathBuf {
    dest.with_extension("json")
}

async fn download_asset(client: &reqwest::Client, url: &str, dest: &Path) -> Result<(), String> {
    let resp = client
        .get(url)
        .timeout(std::time::Duration::from_secs(45))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    let etag = resp
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(String::from);
    let len = resp.content_length().unwrap_or(0);

    let tmp = dest.with_extension("part");
    let mut out = tokio::fs::File::create(&tmp).await.map_err(|e| e.to_string())?;
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        out.write_all(&chunk.map_err(|e| e.to_string())?).await.map_err(|e| e.to_string())?;
    }
    out.flush().await.map_err(|e| e.to_string())?;
    drop(out);
    tokio::fs::rename(&tmp, dest).await.map_err(|e| e.to_string())?;

    let meta = AssetCacheMeta { etag, len };
    let _ = fs::write(asset_cache_meta_path(dest), serde_json::to_string(&meta).unwrap_or_default());
    Ok(())
}

/// Фоновая проверка: админ мог залить новый логотип по той же ссылке.
async fn revalidate_asset(app: AppHandle, client: reqwest::Client, url: String, dest: PathBuf) {
    let Ok(resp) = client
        .head(&url)
        .timeout(std::time::Duration::from_secs(10))
        .send()
        .await
    else {
        return;
    };
    if !resp.status().is_success() {
        return; // CDN не отвечает на HEAD — считаем кэш годным
    }
    let meta: AssetCacheMeta = fs::read_to_string(asset_cache_meta_path(&dest))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| AssetCacheMeta {
            etag: None,
            len: fs::metadata(&dest).map(|m| m.len()).unwrap_or(0),
        });
    let remote_etag = resp
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(String::from);
    let stale = if let (Some(remote), Some(local)) = (&remote_etag, &meta.etag) {
        remote != local
    } else if let Some(remote) = resp.content_length() {
        remote != meta.len
    } else {
        false
    };
    if stale && download_asset(&client, &url, &dest).await.is_ok() {
        let _ = app.emit(
            "asset-cache-updated",
            serde_json::json!({ "url": url, "path": dest.to_string_lossy() }),
        );
    }
}

/// Скачивает все изображения конфига в %APPDATA%\.riv_launcher\asset_cache.
/// Возвращает соответствие URL → локальный путь. Ошибки отдельных файлов не
/// ломают остальные: фронт просто оставляет для них сетевой URL.
#[tauri::command]
pub async fn prefetch_assets(app: AppHandle, urls: Vec<String>) -> Result<HashMap<String, String>, String> {
    let dir = asset_cache_dir();
    launcher::ensure_dir(&dir);
    let client = launcher::http_client();

    let mut unique = Vec::new();
    let mut seen = HashSet::new();
    for url in urls {
        if !(url.starts_with("http://") || url.starts_with("https://")) {
            continue;
        }
        if seen.insert(url.clone()) {
            unique.push(url);
        }
    }

    let results = futures_util::stream::iter(unique.into_iter().map(|url| {
        let client = client.clone();
        let dir = dir.clone();
        let app = app.clone();
        async move {
            let dest = dir.join(asset_cache_name(&url));
            if dest.exists() {
                let _ = tauri::async_runtime::spawn(revalidate_asset(app, client, url.clone(), dest.clone()));
                return (url, Ok(dest));
            }
            let result = download_asset(&client, &url, &dest).await.map(|_| dest);
            (url, result)
        }
    }))
    .buffer_unordered(6)
    .collect::<Vec<(String, Result<PathBuf, String>)>>()
    .await;

    let mut cached = HashMap::new();
    for (url, result) in results {
        if let Ok(path) = result {
            cached.insert(url, path.to_string_lossy().to_string());
        }
    }
    Ok(cached)
}

#[cfg(test)]
mod asset_cache_tests {
    use super::asset_cache_name;

    #[test]
    fn hashes_the_url_and_keeps_a_safe_extension() {
        let a = asset_cache_name("https://example.org/logo.PNG?v=1");
        let b = asset_cache_name("https://example.org/logo.PNG?v=2");
        assert!(a.ends_with(".PNG"));
        assert_ne!(a, b);
        assert_eq!(a.len(), 16 + 1 + 3);
    }

    #[test]
    fn falls_back_to_bin_for_urls_without_an_extension() {
        let name = asset_cache_name("https://example.org/image");
        assert!(name.ends_with(".bin"));
    }
}

#[tauri::command]
pub async fn extract_zip(zip_path: String, instance_id: String) -> Result<String, String> {
    let zip_path = PathBuf::from(&zip_path);
    if !zip_path.exists() {
        return Err(format!("File not found: {}", zip_path.display()));
    }
    let dest = launcher::instances_dir().join(&instance_id);
    launcher::ensure_dir(&dest);
    launcher::extract_zip_to(&zip_path, &dest)
        .map_err(|e| format!("Failed to extract ZIP: {}", e))?;
    let _ = fs::remove_file(&zip_path);
    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn extract_addon(
    zip_path: String,
    instance_id: String,
    addon_id: String,
) -> Result<String, String> {
    let zip_path = PathBuf::from(&zip_path);
    if !zip_path.exists() {
        return Err(format!("File not found: {}", zip_path.display()));
    }
    if !launcher::instances_dir().join(&instance_id).exists() {
        return Err("Сборка не установлена. Сначала скачайте сборку.".to_string());
    }
    let dest = launcher::instance_game_dir(&instance_id);
    // Состав аддона берём из архива, а не из разницы содержимого папки:
    // при переустановке моды уже лежат на месте и в «добавленные» не попадают,
    // из-за чего манифест обнулялся и список модов в UI пропадал.
    let from_zip = launcher::list_zip_jars(&zip_path);
    let mut mods: Vec<String> = launcher::load_addon_manifest(&instance_id, &addon_id)
        .into_iter()
        .filter(|rel| {
            dest.join(rel).exists() || dest.join(format!("{}.disabled", rel)).exists()
        })
        .collect();
    launcher::extract_zip_to(&zip_path, &dest)
        .map_err(|e| format!("Failed to extract addon: {}", e))?;
    let _ = fs::remove_file(&zip_path);
    for rel in from_zip {
        if !mods.contains(&rel) {
            mods.push(rel);
        }
    }
    mods.sort();
    launcher::save_addon_manifest(&instance_id, &addon_id, &mods)?;
    Ok(dest.to_string_lossy().to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddonModEntry {
    pub rel_path: String,
    pub file_name: String,
    pub enabled: bool,
}

#[tauri::command]
pub fn get_addon_mods(instance_id: String, addon_id: String) -> Vec<AddonModEntry> {
    let mods = launcher::load_addon_manifest(&instance_id, &addon_id);
    let game_dir = launcher::instance_game_dir(&instance_id);
    mods.iter()
        .map(|rel| {
            let file_name = std::path::Path::new(rel)
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| rel.clone());
            let enabled = game_dir.join(rel).exists();
            AddonModEntry {
                rel_path: rel.clone(),
                file_name,
                enabled,
            }
        })
        .collect()
}

/**
 * Путь мода внутри папки сборки: «mods/foo.jar». Принимает и обратный слэш —
 * манифесты до 0.5.16 хранили «mods\foo.jar», из-за чего проверка на '\'
 * делала переключатели модов нерабочими на Windows.
 */
fn normalize_rel_path(rel: &str) -> Option<String> {
    let normalized = rel.replace('\\', "/");
    let bad = normalized.is_empty()
        || normalized.starts_with('/')
        || normalized.contains(':')
        || normalized
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == "..");
    if bad {
        None
    } else {
        Some(normalized)
    }
}

#[tauri::command]
pub fn set_addon_mod_enabled(
    instance_id: String,
    addon_id: String,
    rel_path: String,
    enabled: bool,
) -> Result<(), String> {
    let _ = addon_id;
    let Some(rel_path) = normalize_rel_path(&rel_path) else {
        return Err("Недопустимый путь к моду.".to_string());
    };
    let game_dir = launcher::instance_game_dir(&instance_id);
    let target = game_dir.join(&rel_path);
    let disabled_target = game_dir.join(format!("{}.disabled", rel_path));
    let result = if enabled {
        if target.exists() {
            return Ok(());
        }
        if disabled_target.exists() {
            fs::rename(&disabled_target, &target)
        } else {
            return Err("Файл мода не найден. Переустановите аддон.".to_string());
        }
    } else {
        if disabled_target.exists() {
            return Ok(());
        }
        if target.exists() {
            fs::rename(&target, &disabled_target)
        } else {
            return Err("Файл мода не найден. Переустановите аддон.".to_string());
        }
    };
    result.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_file(path: String) -> Result<(), String> {
    let path = PathBuf::from(&path);
    if !path.exists() {
        return Ok(());
    }
    match fs::remove_file(&path) {
        Ok(_) => Ok(()),
        Err(e) => {
            if e.kind() == std::io::ErrorKind::NotFound {
                Ok(())
            } else {
                Err(e.to_string())
            }
        }
    }
}

#[tauri::command]
pub fn delete_instance(instance_id: String) -> Result<(), String> {
    let dir = launcher::instances_dir().join(&instance_id);
    if !dir.exists() {
        return Ok(());
    }
    fs::remove_dir_all(&dir).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn backup_instance(instance_id: String) -> Result<usize, String> {
    launcher::backup_instance(&instance_id)
}

#[tauri::command]
pub fn list_instance_entries(instance_id: String) -> Result<Vec<launcher::InstanceEntry>, String> {
    launcher::list_instance_entries(&instance_id)
}

#[tauri::command]
pub fn backup_selected(instance_id: String, items: Vec<String>) -> Result<usize, String> {
    launcher::backup_selected(&instance_id, &items)
}

#[tauri::command]
pub fn restore_backup(instance_id: String) -> Result<usize, String> {
    launcher::restore_backup(&instance_id)
}

#[tauri::command]
pub fn get_installed_version(instance_id: String) -> Option<String> {
    launcher::get_installed_version(&instance_id)
}

#[tauri::command]
pub fn set_installed_version(instance_id: String, version: String) -> Result<(), String> {
    launcher::set_installed_version(&instance_id, &version)
}

#[tauri::command]
pub fn get_all_installed_versions() -> HashMap<String, String> {
    launcher::get_all_installed_versions()
}

#[tauri::command]
pub fn get_launcher_dir() -> String {
    launcher::launcher_dir().to_string_lossy().to_string()
}

#[tauri::command]
pub fn get_launcher_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Полный объём физической памяти машины в мегабайтах.
/// Нужен для автоподбора выделяемой Minecraft памяти.
#[cfg(windows)]
#[tauri::command]
pub fn get_total_memory_mb() -> u64 {
    #[repr(C)]
    struct MemoryStatusEx {
        length: u32,
        memory_load: u32,
        total_phys: u64,
        avail_phys: u64,
        total_page_file: u64,
        avail_page_file: u64,
        total_virtual: u64,
        avail_virtual: u64,
        avail_extended_virtual: u64,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(buffer: *mut MemoryStatusEx) -> i32;
    }

    let mut status = MemoryStatusEx {
        length: std::mem::size_of::<MemoryStatusEx>() as u32,
        memory_load: 0,
        total_phys: 0,
        avail_phys: 0,
        total_page_file: 0,
        avail_page_file: 0,
        total_virtual: 0,
        avail_virtual: 0,
        avail_extended_virtual: 0,
    };
    unsafe {
        if GlobalMemoryStatusEx(&mut status) != 0 {
            return status.total_phys / (1024 * 1024);
        }
    }
    0
}

#[cfg(not(windows))]
#[tauri::command]
pub fn get_total_memory_mb() -> u64 {
    0
}


#[tauri::command]
pub fn install_launcher_update(app: AppHandle, installer_path: String) -> Result<(), String> {
    let path = PathBuf::from(&installer_path);
    if !path.exists() {
        return Err(format!("Инсталлятор не найден: {}", installer_path));
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let ext = path
            .extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        // Запускаем инсталлятор через `start` — он создаёт независимый процесс
        if ext == "msi" {
            std::process::Command::new("cmd")
                .args(["/c", "start", "", "msiexec", "/i", &installer_path, "/passive", "/norestart"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        } else {
            std::process::Command::new("cmd")
                .args(["/c", "start", "", &installer_path, "/S"])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }
    #[cfg(not(windows))]
    {
        std::process::Command::new(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    // Даём инсталлятору запуститься, затем закрываем лаунчер
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        handle.exit(0);
    });
    Ok(())
}

// --- Server List Ping (SLP): онлайн сервера Minecraft ---

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerStatus {
    pub online: bool,
    pub players: u32,
    pub max_players: u32,
    pub version: Option<String>,
}

/// Разбирает "host", "host:port" → (host, port). Порт по умолчанию 25565.
fn parse_server_address(addr: &str) -> (String, u16) {
    let addr = addr.trim();
    if let Some((host, port)) = addr.rsplit_once(':') {
        if let Ok(port) = port.trim().parse::<u16>() {
            return (host.trim().to_string(), port);
        }
    }
    (addr.to_string(), 25565)
}

fn write_varint(buf: &mut Vec<u8>, mut value: i32) {
    loop {
        let mut byte = (value & 0x7F) as u8;
        value >>= 7;
        if value != 0 {
            byte |= 0x80;
        }
        buf.push(byte);
        if value == 0 {
            break;
        }
    }
}

async fn read_varint(stream: &mut tokio::net::TcpStream) -> Result<i32, String> {
    use tokio::io::AsyncReadExt;
    let mut num: i32 = 0;
    let mut count = 0u32;
    loop {
        let mut byte = [0u8; 1];
        stream.read_exact(&mut byte).await.map_err(|e| e.to_string())?;
        num |= ((byte[0] & 0x7F) as i32) << (count * 7);
        count += 1;
        if count > 5 {
            return Err("varint too long".into());
        }
        if byte[0] & 0x80 == 0 {
            break;
        }
    }
    Ok(num)
}

fn read_varint_slice(buf: &[u8], pos: &mut usize) -> Result<i32, String> {
    let mut num: i32 = 0;
    let mut count = 0u32;
    loop {
        let Some(&byte) = buf.get(*pos) else {
            return Err("unexpected end of packet".into());
        };
        *pos += 1;
        num |= ((byte & 0x7F) as i32) << (count * 7);
        count += 1;
        if count > 5 {
            return Err("varint too long".into());
        }
        if byte & 0x80 == 0 {
            break;
        }
    }
    Ok(num)
}

/// Server List Ping по протоколу Minecraft Java (status handshake → JSON).
async fn slp_ping_inner(host: &str, port: u16) -> Result<ServerStatus, String> {
    use tokio::io::AsyncReadExt;
    let mut stream = tokio::net::TcpStream::connect((host, port))
        .await
        .map_err(|e| format!("connect: {}", e))?;

    // Handshake: id=0, protocol version, host, port, next state=1 (status)
    let mut body: Vec<u8> = Vec::new();
    write_varint(&mut body, 0x00);
    write_varint(&mut body, 770);
    let host_bytes = host.as_bytes();
    write_varint(&mut body, host_bytes.len() as i32);
    body.extend_from_slice(host_bytes);
    body.extend_from_slice(&port.to_be_bytes());
    write_varint(&mut body, 1);
    let mut packet: Vec<u8> = Vec::new();
    write_varint(&mut packet, body.len() as i32);
    packet.extend_from_slice(&body);
    // Status Request (id=0, пустой) — отправляем одним сегментом с handshake:
    // часть прокси/антиботов закрывает соединение при раздробленной отправке
    packet.extend_from_slice(&[0x01, 0x00]);
    stream.write_all(&packet).await.map_err(|e| format!("write handshake: {}", e))?;

    // Ответ: [длина varint] [id varint] [строка varint + utf8 JSON]
    let len = read_varint(&mut stream).await?;
    if len <= 0 || len > 64 * 1024 {
        return Err(format!("invalid status packet length: {}", len));
    }
    let mut buf = vec![0u8; len as usize];
    stream.read_exact(&mut buf).await.map_err(|e| format!("read body: {}", e))?;
    let mut pos = 0usize;
    let _packet_id = read_varint_slice(&buf, &mut pos)?;
    let str_len = read_varint_slice(&buf, &mut pos)?;
    let end = pos + str_len as usize;
    if end > buf.len() {
        return Err("invalid status string length".to_string());
    }
    let json: Value = serde_json::from_slice(&buf[pos..end]).map_err(|e| format!("parse json: {}", e))?;

    let players = json
        .pointer("/players/online")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let max_players = json
        .pointer("/players/max")
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let version = json
        .pointer("/version/name")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    Ok(ServerStatus {
        online: true,
        players,
        max_players,
        version,
    })
}

/// Недоступный сервер — не ошибка, а online: false.
async fn slp_ping(host: &str, port: u16) -> ServerStatus {
    let offline = || ServerStatus {
        online: false,
        players: 0,
        max_players: 0,
        version: None,
    };
    match tokio::time::timeout(
        std::time::Duration::from_secs(5),
        slp_ping_inner(host, port),
    )
    .await
    {
        Ok(Ok(status)) => status,
        Ok(Err(_)) | Err(_) => offline(),
    }
}

#[tauri::command]
pub async fn ping_server(server_ip: String) -> Result<ServerStatus, String> {
    let (host, port) = parse_server_address(&server_ip);
    if host.is_empty() {
        return Ok(ServerStatus {
            online: false,
            players: 0,
            max_players: 0,
            version: None,
        });
    }
    Ok(slp_ping(&host, port).await)
}

#[tauri::command]
pub fn get_instance_info(instance_id: String) -> InstanceInfo {
    let dir = launcher::instances_dir().join(&instance_id);
    if dir.exists() {
        let items = fs::read_dir(&dir).map(|it| it.count()).unwrap_or(0);
        return InstanceInfo {
            installed: items > 0,
            path: Some(dir.to_string_lossy().to_string()),
        };
    }
    InstanceInfo {
        installed: false,
        path: None,
    }
}

#[tauri::command]
pub fn load_settings() -> LauncherSettings {
    let path = launcher::launcher_dir().join("settings.json");
    if let Ok(content) = fs::read_to_string(&path) {
        if let Ok(settings) = serde_json::from_str::<LauncherSettings>(&content) {
            return settings;
        }
    }
    LauncherSettings {
        first_launch: true,
        ..Default::default()
    }
}

#[tauri::command]
pub fn save_settings(settings: LauncherSettings) -> Result<(), String> {
    let dir = launcher::launcher_dir();
    launcher::ensure_dir(&dir);
    let path = dir.join("settings.json");
    let json = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn restart_launcher(app: AppHandle) {
    app.request_restart();
}

#[tauri::command]
pub async fn launch_minecraft(
    app: AppHandle,
    params: launcher::LaunchParams,
) -> Result<launcher::LaunchResult, String> {
    launcher::launch_minecraft(app, params).await
}

#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    if url.starts_with("http://") || url.starts_with("https://") {
        app.opener().open_url(&url, None::<&str>).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_instance_folder(app: AppHandle, instance_id: String) -> Result<(), String> {
    let dir = launcher::instances_dir().join(&instance_id);
    if dir.exists() {
        app.opener().open_path(dir.to_string_lossy().to_string(), None::<&str>).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn open_launcher_folder(app: AppHandle) -> Result<(), String> {
    let dir = launcher::launcher_dir();
    launcher::ensure_dir(&dir);
    app.opener().open_path(dir.to_string_lossy().to_string(), None::<&str>).map_err(|e| e.to_string())?;
    Ok(())
}

// --- Discord Rich Presence ---

/// Обновить плитку Discord RPC. details = «статус • никнейм [• Devmode]»,
/// state = название сборки, start — epoch-ms начала сессии (таймер «elapsed»);
/// протокол Discord ждёт секунды, поэтому конвертируем здесь.
#[tauri::command]
pub fn set_discord_presence(
    details: String,
    state: Option<String>,
    start_timestamp: Option<u64>,
    large_image: Option<String>,
    large_text: Option<String>,
    buttons: Option<Vec<crate::discord_rpc::ActivityButton>>,
) {
    let start = start_timestamp.map(|ms| ms / 1000);
    crate::discord_rpc::set_activity(crate::discord_rpc::Activity {
        details,
        state,
        start,
        large_image,
        large_text,
        buttons,
    });
}

/// Убрать плитку Discord RPC.
#[tauri::command]
pub fn clear_discord_presence() {
    crate::discord_rpc::clear_activity();
}
