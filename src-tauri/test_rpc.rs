// Точный повтор логики discord_rpc.rs из лаунчера — отладочный стенд.
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};

const CLIENT_ID: &str = "1545105117299212328";
const PIPE_PREFIX: &str = r"\\.\pipe\discord-ipc-";

fn send_frame(pipe: &mut File, opcode: u32, payload: &str) -> std::io::Result<()> {
    let mut frame = Vec::with_capacity(payload.len() + 8);
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&(payload.len() as u32).to_le_bytes());
    frame.extend_from_slice(payload.as_bytes());
    pipe.write_all(&frame)
}

fn read_frame(pipe: &mut File) -> std::io::Result<String> {
    let mut header = [0u8; 8];
    pipe.read_exact(&mut header)?;
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    let mut body = vec![0u8; len];
    pipe.read_exact(&mut body)?;
    Ok(String::from_utf8_lossy(&body).to_string())
}

fn main() {
    for i in 0..10u32 {
        let path = format!("{}{}", PIPE_PREFIX, i);
        let Ok(mut pipe) = OpenOptions::new().read(true).write(true).open(&path) else {
            println!("pipe {} not available", i);
            continue;
        };
        println!("opened {}", path);

        let handshake = format!("{{\"v\":1,\"client_id\":\"{}\"}}", CLIENT_ID);
        send_frame(&mut pipe, 0, &handshake).expect("handshake write");
        println!("handshake reply: {}", read_frame(&mut pipe).expect("handshake reply"));

        let payload = format!(
            "{{\"cmd\":\"SET_ACTIVITY\",\"args\":{{\"pid\":{},\"activity\":{{\"details\":\"{}\",\"state\":\"{}\",\"type\":0}}}},\"nonce\":\"1\"}}",
            std::process::id(), "Тест из Rust • debug", "Debug Pack"
        );
        send_frame(&mut pipe, 1, &payload).expect("set write");
        println!("set reply: {}", read_frame(&mut pipe).expect("set reply"));
        return;
    }
    println!("no discord pipe found");
}
