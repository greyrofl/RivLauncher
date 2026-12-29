//! Discord Rich Presence через локальный IPC-пайп Discord.
//!
//! Формат кадра: [u32 LE opcode][u32 LE длина][JSON]. Handshake (op 0),
//! затем SET_ACTIVITY (op 1). Discord шлёт PING (op 3) — отвечаем PONG (op 4),
//! иначе через некоторое время он закрывает соединение.
//!
//! Важно: пайп Discord на Windows открывается в tokio как асинхронный
//! (`NamedPipeClient`). Раньше чтение и запись шли из разных потоков через
//! синхронный `std::fs::File`: на синхронном named pipe одновременные ReadFile
//! и WriteFile блокируют друг друга, поэтому после первого SET_ACTIVITY
//! менеджер зависал и больше не обновлял статус.

use serde::Deserialize;
use serde_json::{json, Value};
use std::io;
use std::sync::OnceLock;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt, ReadHalf, WriteHalf};
use tokio::net::windows::named_pipe::{ClientOptions, NamedPipeClient};
use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver, UnboundedSender};

/// На сколько ждём появления Discord перед next попыткой.
const RECONNECT_DELAY: Duration = Duration::from_secs(3);

/// ID приложения в Discord Developer Portal (в списке отображается как «Riv launcher»).
const CLIENT_ID: &str = "1545105117299212328";
const PIPE_PREFIX: &str = r"\\.\pipe\discord-ipc-";
const PIPE_COUNT: u32 = 10;

// Коды кадров Discord IPC.
const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;
const OP_PING: u32 = 3;
const OP_PONG: u32 = 4;

/// Кнопка под активностью Discord (максимум 2 на активность).
#[derive(Clone, Deserialize, Debug)]
pub struct ActivityButton {
    pub label: String,
    pub url: String,
}

/// Данные плитки Discord (Rich Presence).
#[derive(Clone)]
pub struct Activity {
    /// details = «статус • ник [• Devmode]».
    pub details: String,
    /// state = вторая строка (страница лаунчера или название сборки).
    pub state: Option<String>,
    /// Начало сессии в секундах (эпоха Unix) для таймера Discord.
    pub start: Option<u64>,
    /// Ключ ассета в Discord Developer Portal (логотип сборки).
    pub large_image: Option<String>,
    /// Подсказка при наведении на картинку.
    pub large_text: Option<String>,
    /// Кнопки-ссылки под активностью.
    pub buttons: Option<Vec<ActivityButton>>,
}

enum Command {
    Set(Activity),
    Clear,
}

enum Event {
    Command(Command),
    /// Соединение с Discord закрылось; id нужен, чтобы не реагировать
    /// на события от уже заменённого соединения.
    Closed(u64),
}

struct ConnectionHandle {
    id: u64,
    /// Очередь готовых кадров в задачу-писатель.
    write_tx: UnboundedSender<Vec<u8>>,
}

enum Incoming {
    Ping,
    Close(String),
    Frame(Value),
    Other,
}

static SENDER: OnceLock<UnboundedSender<Event>> = OnceLock::new();

/// Инициализировать менеджер RPC. Вызывается один раз при старте приложения.
pub fn init() {
    let (tx, rx) = unbounded_channel();
    if SENDER.set(tx.clone()).is_ok() {
        std::thread::Builder::new()
            .name("discord-rpc".into())
            .spawn(move || {
                let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                else {
                    return;
                };
                runtime.block_on(manager(rx, tx));
            })
            .ok();
    }
}

/// Установить/обновить активность. Если Discord не запущен — запомним её
/// и отправим, как только соединение появится.
pub fn set_activity(activity: Activity) {
    if let Some(tx) = SENDER.get() {
        let _ = tx.send(Event::Command(Command::Set(activity)));
    } else {
        eprintln!("[discord-rpc] drop: manager not initialised");
    }
}

/// Убрать активность из профиля Discord.
pub fn clear_activity() {
    if let Some(tx) = SENDER.get() {
        let _ = tx.send(Event::Command(Command::Clear));
    }
}

fn frame_bytes(opcode: u32, payload: &str) -> Vec<u8> {
    let mut frame = Vec::with_capacity(payload.len() + 8);
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    frame.extend_from_slice(payload.as_bytes());
    frame
}

async fn write_frame(
    writer: &mut WriteHalf<NamedPipeClient>,
    opcode: u32,
    payload: &str,
) -> io::Result<()> {
    writer.write_all(&frame_bytes(opcode, payload)).await?;
    writer.flush().await
}

fn take_frame(buffer: &mut Vec<u8>) -> Option<(u32, Vec<u8>)> {
    if buffer.len() < 8 {
        return None;
    }
    let opcode = u32::from_le_bytes(buffer[0..4].try_into().ok()?);
    let len = u32::from_le_bytes(buffer[4..8].try_into().ok()?) as usize;
    if len > 4 * 1024 * 1024 || buffer.len() < 8 + len {
        return None;
    }
    let body = buffer[8..8 + len].to_vec();
    buffer.drain(..8 + len);
    Some((opcode, body))
}

async fn read_incoming(
    reader: &mut ReadHalf<NamedPipeClient>,
    buffer: &mut Vec<u8>,
) -> io::Result<Incoming> {
    loop {
        if let Some((opcode, body)) = take_frame(buffer) {
            return Ok(match opcode {
                OP_PING => Incoming::Ping,
                OP_CLOSE => Incoming::Close(String::from_utf8_lossy(&body).to_string()),
                OP_FRAME => Incoming::Frame(
                    serde_json::from_slice(&body).unwrap_or(Value::Null),
                ),
                _ => Incoming::Other,
            });
        }
        let mut chunk = [0u8; 4096];
        let read = reader.read(&mut chunk).await?;
        if read == 0 {
            return Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "discord pipe closed",
            ));
        }
        buffer.extend_from_slice(&chunk[..read]);
    }
}

/// Открыть пайп Discord и запустить задачи чтения/записи.
async fn open_connection(
    events: UnboundedSender<Event>,
    conn_id: u64,
) -> Option<ConnectionHandle> {
    for index in 0..PIPE_COUNT {
        let path = format!("{}{}", PIPE_PREFIX, index);
        let Ok(pipe) = ClientOptions::new().open(&path) else {
            continue;
        };
        let (mut reader, mut writer) = tokio::io::split(pipe);
        let handshake = json!({ "v": 1, "client_id": CLIENT_ID }).to_string();
        if write_frame(&mut writer, OP_HANDSHAKE, &handshake).await.is_err() {
            continue;
        }

        let (write_tx, mut write_rx) = unbounded_channel::<Vec<u8>>();

        let events_writer = events.clone();
        tokio::spawn(async move {
            while let Some(frame) = write_rx.recv().await {
                if writer.write_all(&frame).await.is_err() {
                    break;
                }
                if writer.flush().await.is_err() {
                    break;
                }
            }
            let _ = events_writer.send(Event::Closed(conn_id));
        });

        let events_reader = events;
        let pong_tx = write_tx.clone();
        tokio::spawn(async move {
            let mut buffer = Vec::new();
            loop {
                match read_incoming(&mut reader, &mut buffer).await {
                    Ok(Incoming::Ping) => {
                        if pong_tx.send(frame_bytes(OP_PONG, "{}")).is_err() {
                            break;
                        }
                    }
                    Ok(Incoming::Close(body)) => {
                        eprintln!("[discord-rpc] Discord closed the pipe: {}", body);
                        break;
                    }
                    Ok(Incoming::Frame(value)) => {
                        if value
                            .get("data")
                            .and_then(|d| d.get("code"))
                            .is_some()
                        {
                            eprintln!("[discord-rpc] Discord replied with error: {}", value);
                        }
                    }
                    Ok(Incoming::Other) => {}
                    Err(_) => break,
                }
            }
            let _ = events_reader.send(Event::Closed(conn_id));
        });

        return Some(ConnectionHandle { id: conn_id, write_tx });
    }
    None
}

fn activity_payload(nonce: &str, activity: &Activity) -> String {
    let mut body = json!({ "details": activity.details, "type": 0 });
    if let Some(state) = activity.state.as_deref() {
        if !state.is_empty() {
            body["state"] = Value::String(state.to_string());
        }
    }
    if let Some(ts) = activity.start {
        if ts > 0 {
            body["timestamps"] = json!({ "start": ts });
        }
    }
    if let Some(image) = activity.large_image.as_deref() {
        if !image.is_empty() {
            let mut assets = json!({ "large_image": image });
            if let Some(text) = activity.large_text.as_deref() {
                if !text.is_empty() {
                    assets["large_text"] = Value::String(text.to_string());
                }
            }
            body["assets"] = assets;
        }
    }
    if let Some(buttons) = activity.buttons.as_ref() {
        let list: Vec<Value> = buttons
            .iter()
            .filter_map(|button| {
                let label = button.label.trim();
                let url = button.url.trim();
                if label.is_empty() || !(url.starts_with("https://") || url.starts_with("http://")) {
                    return None;
                }
                // Discord ограничивает подпись 32 символами и максимум 2 кнопки.
                let label: String = label.chars().take(32).collect();
                Some(json!({ "label": label, "url": url }))
            })
            .take(2)
            .collect();
        if !list.is_empty() {
            body["buttons"] = Value::Array(list);
        }
    }
    json!({
        "cmd": "SET_ACTIVITY",
        "args": { "pid": std::process::id(), "activity": body },
        "nonce": nonce,
    })
    .to_string()
}

fn clear_payload(nonce: &str) -> String {
    json!({
        "cmd": "SET_ACTIVITY",
        "args": { "pid": std::process::id(), "activity": null },
        "nonce": nonce,
    })
    .to_string()
}

fn send_payload(handle: &ConnectionHandle, opcode: u32, payload: &str) -> bool {
    handle.write_tx.send(frame_bytes(opcode, payload)).is_ok()
}

async fn manager(mut events: UnboundedReceiver<Event>, events_tx: UnboundedSender<Event>) {
    let mut conn: Option<ConnectionHandle> = None;
    let mut last_set: Option<Activity> = None;
    let mut nonce: u64 = 0;
    let mut next_conn_id: u64 = 1;

    // При закрытии соединения переподключаемся и отправляем последнюю
    // активность заново. Ждём событие не дольше RECONNECT_DELAY, чтобы
    // не крутить цикл вхолостую, если Discord выключен.
    loop {
        let event = if conn.is_none() && last_set.is_some() {
            match tokio::time::timeout(RECONNECT_DELAY, events.recv()).await {
                Ok(event) => event,
                Err(_) => {
                    let id = next_conn_id;
                    next_conn_id += 1;
                    if let Some(handle) = open_connection(events_tx.clone(), id).await {
                        if let Some(activity) = last_set.as_ref() {
                            nonce += 1;
                            let payload = activity_payload(&nonce.to_string(), activity);
                            let _ = send_payload(&handle, OP_FRAME, &payload);
                        }
                        conn = Some(handle);
                    }
                    continue;
                }
            }
        } else {
            events.recv().await
        };

        let Some(event) = event else { return };
        match event {
            Event::Command(Command::Set(activity)) => {
                last_set = Some(activity.clone());
                if conn.is_none() {
                    let id = next_conn_id;
                    next_conn_id += 1;
                    conn = open_connection(events_tx.clone(), id).await;
                }
                if let Some(handle) = conn.as_ref() {
                    nonce += 1;
                    let payload = activity_payload(&nonce.to_string(), &activity);
                    if !send_payload(handle, OP_FRAME, &payload) {
                        conn = None;
                    }
                }
            }
            Event::Command(Command::Clear) => {
                last_set = None;
                if let Some(handle) = conn.as_ref() {
                    nonce += 1;
                    let payload = clear_payload(&nonce.to_string());
                    if !send_payload(handle, OP_FRAME, &payload) {
                        conn = None;
                    }
                }
            }
            Event::Closed(id) => {
                if conn.as_ref().is_some_and(|c| c.id == id) {
                    conn = None;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activity_payload_carries_pack_logo_state_and_timer() {
        let activity = Activity {
            details: "Играет в Minecraft • Player".to_string(),
            state: Some("RIVCRAFT: UNDERFORGE".to_string()),
            start: Some(1700000000),
            large_image: Some("pack_riv_underforge".to_string()),
            large_text: Some("RIVCRAFT: UNDERFORGE".to_string()),
            buttons: Some(vec![
                ActivityButton {
                    label: "Сайт".to_string(),
                    url: "https://rivcraft.ru".to_string(),
                },
                ActivityButton {
                    label: "Discord".to_string(),
                    url: "https://discord.gg/rivlauncher".to_string(),
                },
                ActivityButton {
                    label: "Третья лишняя".to_string(),
                    url: "https://example.org".to_string(),
                },
            ]),
        };
        let payload: Value =
            serde_json::from_str(&activity_payload("42", &activity)).unwrap();
        let body = &payload["args"]["activity"];
        assert_eq!(body["details"], "Играет в Minecraft • Player");
        assert_eq!(body["state"], "RIVCRAFT: UNDERFORGE");
        assert_eq!(body["timestamps"]["start"], 1700000000);
        assert_eq!(body["assets"]["large_image"], "pack_riv_underforge");
        assert_eq!(body["assets"]["large_text"], "RIVCRAFT: UNDERFORGE");
        assert_eq!(body["buttons"].as_array().unwrap().len(), 2);
        assert_eq!(body["buttons"][0]["label"], "Сайт");
        assert_eq!(body["buttons"][0]["url"], "https://rivcraft.ru");
        assert_eq!(payload["nonce"], "42");
    }

    #[test]
    fn menu_payload_omits_assets_to_keep_launcher_logo() {
        let activity = Activity {
            details: "В меню лаунчера • Player".to_string(),
            state: Some("Страница сборки".to_string()),
            start: None,
            large_image: None,
            large_text: None,
            buttons: None,
        };
        let payload: Value =
            serde_json::from_str(&activity_payload("1", &activity)).unwrap();
        let body = &payload["args"]["activity"];
        assert!(body.get("assets").is_none());
        assert!(body.get("timestamps").is_none());
        assert!(body.get("buttons").is_none());
        assert_eq!(body["state"], "Страница сборки");
    }

    #[test]
    fn parses_partial_pipe_frames() {
        let payload = r#"{"cmd":"SET_ACTIVITY"}"#;
        let frame = frame_bytes(OP_FRAME, payload);
        let mut buffer = frame[..5].to_vec();
        assert!(take_frame(&mut buffer).is_none());
        buffer.extend_from_slice(&frame[5..]);
        let (opcode, body) = take_frame(&mut buffer).unwrap();
        assert_eq!(opcode, OP_FRAME);
        assert_eq!(String::from_utf8(body).unwrap(), payload);
        assert!(buffer.is_empty());
    }
}
