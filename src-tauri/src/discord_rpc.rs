//! Discord Rich Presence через локальный IPC-пайп Discord.
//!
//! Протокол простой: кадр = [u32 LE opcode][u32 LE длина][JSON].
//! Handshake (op 0) → SET_ACTIVITY (op 1). Ответы Discord читает отдельный
//! поток-дренаж: он же отвечает PONG на PING (иначе Discord сам закрывает
//! соединение) и сообщает менеджеру, что пайп умер, чтобы тот переподключился
//! сразу, а не ждал следующего сбоя записи.
//!
//! Плитка живёт на стороне Discord: при перезапуске Discord, обрыве пайпа или
//! молча потерянном кадре активность исчезает. Поэтому менеджер:
//!   * переподключается по флагу от дренажа и после сбоя записи;
//!   * переотправляет последнюю активность по таймеру (heartbeat);
//!   * помнит последнюю активность, даже если Discord ещё не был запущен.
//! Внешние вызовы не блокируют: команда уходит фоновому потоку.

use serde_json::{json, Value};
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

/// Как часто переотправлять активность и пробовать переподключиться.
/// Discord может молча потерять кадр, поэтому плитку обновляем регулярно.
const KEEPALIVE_INTERVAL: Duration = Duration::from_secs(10);

/// Сколько ждать READY после handshake. Если Discord не ответил — работаем
/// вслепую (лучше, чем не показывать плитку до следующего тика).
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(3);

/// ID приложения в Discord Developer Portal (название плитки — «Riv launcher»).
const CLIENT_ID: &str = "1545105117299212328";
const PIPE_PREFIX: &str = r"\\.\pipe\discord-ipc-";
const PIPE_COUNT: u32 = 10;

// Опкоды фреймов протокола Discord IPC.
const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;
const OP_PING: u32 = 3;
const OP_PONG: u32 = 4;

/// Последняя установленная активность. Хранится целиком, чтобы heartbeat
/// переотправлял плитку вместе с картинкой сборки.
#[derive(Clone)]
pub struct Activity {
    /// details = «статус • никнейм [• Devmode]».
    pub details: String,
    /// state = страница лаунчера или название играемой сборки.
    pub state: Option<String>,
    pub start: Option<u64>,
    /// Ключ ассета в Discord (логотип сборки).
    pub large_image: Option<String>,
    /// Подпись под картинкой при наведении.
    pub large_text: Option<String>,
}

enum Command {
    Set(Activity),
    Clear,
}

static SENDER: OnceLock<Sender<Command>> = OnceLock::new();

/// Обновить активность. Если Discord не запущен — команда запомнится
/// и уйдёт при следующем подключении (менеджер перепроверяет пайп).
pub fn set_activity(activity: Activity) {
    if let Some(tx) = SENDER.get() {
        let _ = tx.send(Command::Set(activity));
    } else {
        eprintln!("[discord-rpc] drop: manager not initialised");
    }
}

/// Убрать активность (пайп остаётся подключённым, лаунчер продолжает работать).
pub fn clear_activity() {
    if let Some(tx) = SENDER.get() {
        let _ = tx.send(Command::Clear);
    }
}

/// Запуск фонового потока-менеджера. Вызывается один раз из setup.
pub fn init() {
    let (tx, rx) = mpsc::channel();
    if SENDER.set(tx).is_ok() {
        std::thread::Builder::new()
            .name("discord-rpc".into())
            .spawn(move || manager(rx))
            .ok();
    }
}

fn send_frame(pipe: &mut File, opcode: u32, payload: &str) -> std::io::Result<()> {
    let mut frame = Vec::with_capacity(payload.len() + 8);
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    frame.extend_from_slice(payload.as_bytes());
    pipe.write_all(&frame)?;
    pipe.flush()
}

/// Живое соединение с Discord.
struct Connection {
    /// Писатель. Запись идёт только под мьютексом: на PING отвечает дренаж,
    /// и два потока не должны перемешать байты одного кадра.
    pipe: Arc<Mutex<File>>,
    /// true, пока поток-дренаж жив. false = пайп умер (Discord закрылся),
    /// нужно переподключиться даже если запись «успешна».
    alive: Arc<AtomicBool>,
}

impl Connection {
    fn write(&self, opcode: u32, payload: &str) -> bool {
        if !self.alive.load(Ordering::Relaxed) {
            return false;
        }
        let mut pipe = self.pipe.lock().unwrap_or_else(|e| e.into_inner());
        send_frame(&mut pipe, opcode, payload).is_ok()
    }
}

/// Читает ответы Discord, чтобы буфер пайпа не переполнялся: без чтения
/// Discord может вовсе не отдавать ответы, а кадры потеряются.
/// `ready` сигнализирует один раз — получен первый кадр (handshake-ACK).
/// `alive` снимается при обрыве: менеджер по нему сразу переподключается.
fn spawn_drain_reader(
    mut reader: File,
    writer: Arc<Mutex<File>>,
    alive: Arc<AtomicBool>,
    ready: Option<Sender<()>>,
) {
    std::thread::Builder::new()
        .name("discord-rpc-reader".into())
        .spawn(move || {
            let mut ready = ready;
            let mut header = [0u8; 8];
            loop {
                if reader.read_exact(&mut header).is_err() {
                    break;
                }
                let opcode = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
                let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
                let mut body = vec![0u8; len];
                if reader.read_exact(&mut body).is_err() {
                    break;
                }
                if let Some(tx) = ready.take() {
                    let _ = tx.send(());
                }

                match opcode {
                    // Discord держит соединение живым пингами: без PONG он его
                    // закрывает, и плитка пропадает. Отвечаем тем же каналом.
                    OP_PING => {
                        let mut pipe = writer.lock().unwrap_or_else(|e| e.into_inner());
                        if send_frame(&mut pipe, OP_PONG, "{}").is_err() {
                            break;
                        }
                    }
                    // CLOSE и ошибки Discord иначе теряются молча — а именно они
                    // объясняют «плитка просто не появляется».
                    OP_CLOSE => {
                        eprintln!(
                            "[discord-rpc] Discord closed the pipe: {}",
                            String::from_utf8_lossy(&body)
                        );
                        break;
                    }
                    OP_FRAME => {
                        if let Ok(value) = serde_json::from_slice::<Value>(&body) {
                            if value
                                .get("data")
                                .and_then(|d| d.get("code"))
                                .is_some()
                            {
                                eprintln!("[discord-rpc] Discord replied with error: {}", value);
                            }
                        }
                    }
                    _ => {}
                }
            }
            alive.store(false, Ordering::Relaxed);
        })
        .ok();
}

/// Подключение к первому доступному пайпу Discord (discord-ipc-0 … 9).
fn connect() -> Option<Connection> {
    for i in 0..PIPE_COUNT {
        let path = format!("{}{}", PIPE_PREFIX, i);
        let Ok(mut pipe) = OpenOptions::new().read(true).write(true).open(&path) else {
            continue;
        };
        let handshake = json!({ "v": 1, "client_id": CLIENT_ID }).to_string();
        if send_frame(&mut pipe, OP_HANDSHAKE, &handshake).is_err() {
            continue;
        }
        let Ok(reader) = pipe.try_clone() else { continue };
        let alive = Arc::new(AtomicBool::new(true));
        let writer = Arc::new(Mutex::new(pipe));
        let (ready_tx, ready_rx) = mpsc::channel();
        spawn_drain_reader(reader, writer.clone(), alive.clone(), Some(ready_tx));

        // Ждём подтверждение handshake (READY). Не пришло — пайп не бросаем:
        // запись вслепую обычно работает, а отказ оставил бы лаунчер без
        // плитки до следующего тика.
        if ready_rx.recv_timeout(HANDSHAKE_TIMEOUT).is_err() {
            eprintln!("[discord-rpc] no handshake ack on {}, writing without it", path);
        }

        return Some(Connection { pipe: writer, alive });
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
    // Логотип сборки: ключ ассета из Discord Developer Portal. Без ассета
    // Discord показывает обычную иконку приложения (лого лаунчера).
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

/// Отправить кадр, при необходимости подключившись. Мёртвый пайп (по флагу
/// дренажа) или сбой записи = переподключение и один повтор.
/// false — Discord сейчас недоступен.
fn deliver(conn: &mut Option<Connection>, payload: &str) -> bool {
    for _ in 0..2 {
        if conn.as_ref().is_some_and(|c| !c.alive.load(Ordering::Relaxed)) {
            *conn = None;
        }
        if conn.is_none() {
            *conn = connect();
            if conn.is_none() {
                return false;
            }
        }
        if conn.as_ref().expect("just connected").write(OP_FRAME, payload) {
            return true;
        }
        eprintln!("[discord-rpc] write failed, reconnecting");
        *conn = None;
    }
    false
}

fn manager(rx: Receiver<Command>) {
    let mut conn: Option<Connection> = None;
    let mut nonce: u64 = 0;
    // Последняя установленная плитка: команды, отправленные пока Discord не
    // запущен, терялись бы, а после перезапуска Discord активность забывается.
    let mut last_set: Option<Activity> = None;

    loop {
        let cmd = match rx.recv_timeout(KEEPALIVE_INTERVAL) {
            Ok(cmd) => cmd,
            // Тик: переустанавливаем плитку или подключаемся, если Discord
            // запустился позже лаунчера.
            Err(RecvTimeoutError::Timeout) => {
                if let Some(activity) = last_set.clone() {
                    nonce += 1;
                    let payload = activity_payload(&nonce.to_string(), &activity);
                    if !deliver(&mut conn, &payload) {
                        eprintln!("[discord-rpc] Discord unreachable, will retry");
                    }
                }
                continue;
            }
            Err(RecvTimeoutError::Disconnected) => return,
        };

        match cmd {
            Command::Set(activity) => {
                nonce += 1;
                let payload = activity_payload(&nonce.to_string(), &activity);
                last_set = Some(activity);
                if !deliver(&mut conn, &payload) {
                    eprintln!("[discord-rpc] Discord unreachable, presence kept for retry");
                }
            }
            Command::Clear => {
                last_set = None;
                // Нечего очищать, если мы и так не подключены
                if conn.is_none() {
                    continue;
                }
                nonce += 1;
                let payload = clear_payload(&nonce.to_string());
                let _ = deliver(&mut conn, &payload);
            }
        }
    }
}
