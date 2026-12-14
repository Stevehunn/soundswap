use std::{
    fs::{self, OpenOptions},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{
        mpsc::{self, Receiver, SyncSender, TrySendError},
        OnceLock,
    },
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const LOG_FILE_NAME: &str = "diagnostics.log";
const MAX_LOG_BYTES: u64 = 512 * 1024;
const ROTATED_LOG_COUNT: usize = 3;
const QUEUE_CAPACITY: usize = 512;

static LOG_SENDER: OnceLock<SyncSender<LogMessage>> = OnceLock::new();
static LOG_PATH: OnceLock<PathBuf> = OnceLock::new();

enum LogMessage {
    Entry {
        timestamp_ms: u128,
        level: &'static str,
        event: &'static str,
    },
    Flush(mpsc::Sender<()>),
}

/// Start the background writer. File I/O stays off the audio/UI command path.
pub fn initialize(directory: &Path) -> io::Result<()> {
    if LOG_SENDER.get().is_some() {
        return Ok(());
    }

    fs::create_dir_all(directory)?;
    let path = directory.join(LOG_FILE_NAME);
    let (sender, receiver) = mpsc::sync_channel(QUEUE_CAPACITY);

    LOG_PATH
        .set(path.clone())
        .map_err(|_| io::Error::other("Diagnostic logger path was already initialized"))?;

    thread::Builder::new()
        .name("soundswap-diagnostics".to_string())
        .spawn(move || writer_loop(receiver, path))?;

    LOG_SENDER
        .set(sender)
        .map_err(|_| io::Error::other("Diagnostic logger was already initialized"))?;

    Ok(())
}

/// Queue a safe, fixed event identifier without waiting for disk I/O.
pub fn record(level: &'static str, event: &'static str) {
    let Some(sender) = LOG_SENDER.get() else {
        return;
    };

    let timestamp_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();

    match sender.try_send(LogMessage::Entry {
        timestamp_ms,
        level,
        event,
    }) {
        Ok(()) | Err(TrySendError::Full(_)) | Err(TrySendError::Disconnected(_)) => {}
    }
}

/// Flush queued entries and return retained log files, oldest first.
pub fn read_all() -> io::Result<String> {
    let Some(path) = LOG_PATH.get() else {
        return Ok(String::new());
    };

    if let Some(sender) = LOG_SENDER.get() {
        let (flush_sender, flush_receiver) = mpsc::channel();
        sender
            .send(LogMessage::Flush(flush_sender))
            .map_err(|error| io::Error::other(error.to_string()))?;
        flush_receiver
            .recv_timeout(Duration::from_secs(3))
            .map_err(|error| io::Error::new(io::ErrorKind::TimedOut, error.to_string()))?;
    }

    let mut output = String::new();
    for index in (1..=ROTATED_LOG_COUNT).rev() {
        append_file_if_present(&mut output, &rotated_path(path, index))?;
    }
    append_file_if_present(&mut output, path)?;

    Ok(output)
}

fn writer_loop(receiver: Receiver<LogMessage>, path: PathBuf) {
    while let Ok(message) = receiver.recv() {
        match message {
            LogMessage::Entry {
                timestamp_ms,
                level,
                event,
            } => {
                let line = format!("{timestamp_ms}|{level}|{event}\n");
                let _ = append_entry(&path, line.as_bytes());
            }
            LogMessage::Flush(reply) => {
                let _ = reply.send(());
            }
        }
    }
}

fn rotated_path(path: &Path, index: usize) -> PathBuf {
    PathBuf::from(format!("{}.{}", path.to_string_lossy(), index))
}

fn append_file_if_present(output: &mut String, path: &Path) -> io::Result<()> {
    if !path.exists() {
        return Ok(());
    }

    fs::File::open(path)?.read_to_string(output)?;
    Ok(())
}

fn append_entry(path: &Path, entry: &[u8]) -> io::Result<()> {
    let current_size = fs::metadata(path)
        .map(|metadata| metadata.len())
        .unwrap_or(0);

    if current_size.saturating_add(entry.len() as u64) >= MAX_LOG_BYTES {
        rotate_logs(path)?;
    }

    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(entry)?;
    file.flush()
}

fn rotate_logs(path: &Path) -> io::Result<()> {
    let oldest = rotated_path(path, ROTATED_LOG_COUNT);
    if oldest.exists() {
        fs::remove_file(oldest)?;
    }

    for index in (1..ROTATED_LOG_COUNT).rev() {
        let source = rotated_path(path, index);
        if source.exists() {
            fs::rename(source, rotated_path(path, index + 1))?;
        }
    }

    if path.exists() {
        fs::rename(path, rotated_path(path, 1))?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temporary_directory() -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();

        std::env::temp_dir().join(format!(
            "soundswap-diagnostics-test-{}-{unique}",
            std::process::id()
        ))
    }

    #[test]
    fn appends_timestamped_entries_and_reads_them_back() {
        let directory = temporary_directory();
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join(LOG_FILE_NAME);

        append_entry(&path, b"1000|INFO|app.started\n").unwrap();
        append_entry(&path, b"2000|ERROR|profile.activation.failed\n").unwrap();

        let mut contents = String::new();
        append_file_if_present(&mut contents, &path).unwrap();

        assert_eq!(
            contents,
            "1000|INFO|app.started\n2000|ERROR|profile.activation.failed\n"
        );

        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn rotates_logs_without_exceeding_the_configured_file_limit() {
        let directory = temporary_directory();
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join(LOG_FILE_NAME);
        let entry = vec![b'x'; (MAX_LOG_BYTES / 2) as usize];

        append_entry(&path, &entry).unwrap();
        append_entry(&path, &entry).unwrap();

        assert!(path.exists());
        assert!(rotated_path(&path, 1).exists());
        assert!(fs::metadata(&path).unwrap().len() <= MAX_LOG_BYTES);
        assert!(fs::metadata(rotated_path(&path, 1)).unwrap().len() <= MAX_LOG_BYTES);

        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn keeps_only_the_configured_number_of_rotated_files() {
        let directory = temporary_directory();
        fs::create_dir_all(&directory).unwrap();
        let path = directory.join(LOG_FILE_NAME);
        let entry = vec![b'x'; (MAX_LOG_BYTES / 2) as usize];

        for _ in 0..(ROTATED_LOG_COUNT + 3) {
            append_entry(&path, &entry).unwrap();
        }

        for index in 1..=ROTATED_LOG_COUNT {
            assert!(rotated_path(&path, index).exists());
        }
        assert!(!rotated_path(&path, ROTATED_LOG_COUNT + 1).exists());

        fs::remove_dir_all(directory).unwrap();
    }
}