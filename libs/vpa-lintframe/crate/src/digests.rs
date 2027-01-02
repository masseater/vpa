use std::collections::{HashMap, HashSet};
use std::fmt::Write as _;
use std::fs::{self, File, Metadata};
use std::io::{self, Write as _};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use rayon::iter::{IntoParallelRefIterator as _, ParallelIterator as _};
use sha2::{Digest as _, Sha256};

const SETTLING_TIME: Duration = Duration::from_secs(2);
const DIGEST_LENGTH: usize = 64;
const SEPARATOR: char = '\0';

#[derive(Clone, PartialEq, Eq)]
struct Stamp {
    text: String,
    changed: Duration,
}

#[derive(Clone)]
struct Known {
    stamp: String,
    digest: String,
}

type Store = HashMap<String, Known>;

enum Seen {
    Remembered(String),
    Read {
        stamp: Option<Stamp>,
        digest: String,
    },
}

#[cfg(unix)]
fn stamp_of(metadata: &Metadata) -> Option<Stamp> {
    use std::os::unix::fs::MetadataExt as _;

    let seconds = u64::try_from(metadata.ctime()).ok()?;
    let nanos = u32::try_from(metadata.ctime_nsec()).ok()?;
    Some(Stamp {
        text: format!(
            "{}:{}:{}:{}.{}:{seconds}.{nanos}",
            metadata.dev(),
            metadata.ino(),
            metadata.size(),
            metadata.mtime(),
            metadata.mtime_nsec(),
        ),
        changed: Duration::new(seconds, nanos),
    })
}

#[cfg(not(unix))]
const fn stamp_of(_metadata: &Metadata) -> Option<Stamp> {
    None
}

fn digest_of(bytes: &[u8]) -> String {
    let mut text = String::with_capacity(DIGEST_LENGTH);
    for byte in Sha256::digest(bytes) {
        let _ = write!(text, "{byte:02x}");
    }
    text
}

fn is_digest(text: &str) -> bool {
    text.len() == DIGEST_LENGTH && text.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn load(store: &Path) -> Store {
    let text = fs::read_to_string(store).unwrap_or_default();
    let fields: Vec<&str> = text.split(SEPARATOR).collect();
    fields
        .as_chunks()
        .0
        .iter()
        .filter(|[_, _, digest]| is_digest(digest))
        .map(|[path, stamp, digest]| {
            (
                (*path).to_owned(),
                Known {
                    stamp: (*stamp).to_owned(),
                    digest: (*digest).to_owned(),
                },
            )
        })
        .collect()
}

fn see(root: &Path, known: &Store, path: &str) -> Option<Seen> {
    let file = root.join(path);
    let metadata = fs::metadata(&file).ok()?;
    if !metadata.is_file() {
        return None;
    }
    let stamp = stamp_of(&metadata);
    let remembered = known.get(path).filter(|known| {
        stamp
            .as_ref()
            .is_some_and(|stamp| stamp.text == known.stamp)
    });
    if let Some(Known { digest, .. }) = remembered {
        return Some(Seen::Remembered(digest.clone()));
    }
    let digest = digest_of(&fs::read(&file).ok()?);
    Some(Seen::Read { stamp, digest })
}

fn is_current(root: &Path, path: &str, known: &Known) -> bool {
    fs::metadata(root.join(path))
        .ok()
        .and_then(|metadata| stamp_of(&metadata))
        .is_some_and(|stamp| stamp.text == known.stamp)
}

fn draft_beside(store: &Path) -> io::Result<(PathBuf, File)> {
    if let Some(directory) = store.parent() {
        fs::create_dir_all(directory)?;
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let mut name = store.as_os_str().to_owned();
    name.push(format!(".{}.{}", std::process::id(), now.as_nanos()));
    let draft = PathBuf::from(name);
    let file = File::create_new(&draft)?;
    Ok((draft, file))
}

fn write_draft(mut file: File, store: &Store) -> io::Result<()> {
    let mut text = String::new();
    for (path, Known { stamp, digest }) in store {
        for field in [path, stamp, digest] {
            text.push_str(field);
            text.push(SEPARATOR);
        }
    }
    file.write_all(text.as_bytes())
}

struct Learned<'run> {
    root: &'run Path,
    store: &'run Path,
    started: Instant,
    read: Vec<(&'run str, Stamp, &'run str)>,
}

fn merged(learned: &Learned<'_>, file: &File) -> io::Result<Option<Store>> {
    let Some(now) = stamp_of(&file.metadata()?) else {
        return Ok(None);
    };
    let settled = now
        .changed
        .saturating_sub(learned.started.elapsed())
        .saturating_sub(SETTLING_TIME);
    let read: HashSet<&str> = learned.read.iter().map(|(path, ..)| *path).collect();
    let fresh: Store = learned
        .read
        .iter()
        .filter(|(_, stamp, _)| stamp.changed < settled)
        .map(|(path, stamp, digest)| {
            (
                (*path).to_owned(),
                Known {
                    stamp: stamp.text.clone(),
                    digest: (*digest).to_owned(),
                },
            )
        })
        .collect();
    if fresh.is_empty() {
        return Ok(None);
    }
    let mut store = load(learned.store);
    store.retain(|path, known| {
        !read.contains(path.as_str()) && is_current(learned.root, path, known)
    });
    store.extend(fresh);
    Ok(Some(store))
}

fn save(learned: &Learned<'_>) -> io::Result<()> {
    let (draft, file) = draft_beside(learned.store)?;
    let saved = merged(learned, &file).and_then(|store| match store {
        Some(store) => {
            write_draft(file, &store)?;
            fs::rename(&draft, learned.store)?;
            Ok(true)
        }
        None => Ok(false),
    });
    if !matches!(saved, Ok(true)) {
        fs::remove_file(&draft)?;
    }
    saved.map(|_| ())
}

#[must_use]
pub fn digest_files(root: &Path, store: &Path, paths: &[String]) -> Vec<Option<String>> {
    let started = Instant::now();
    let known = load(store);
    let seen: Vec<Option<Seen>> = paths
        .par_iter()
        .map(|path| see(root, &known, path))
        .collect();
    let read: Vec<_> = paths
        .iter()
        .zip(&seen)
        .filter_map(|(path, seen)| match seen {
            Some(Seen::Read {
                stamp: Some(stamp),
                digest,
            }) => Some((path.as_str(), stamp.clone(), digest.as_str())),
            _ => None,
        })
        .collect();
    if !read.is_empty() {
        let _ = save(&Learned {
            root,
            store,
            started,
            read,
        });
    }
    seen.into_iter()
        .map(|seen| {
            seen.map(|seen| match seen {
                Seen::Remembered(digest) | Seen::Read { digest, .. } => digest,
            })
        })
        .collect()
}

#[macro_export]
macro_rules! digests {
    () => {
        #[expect(
            unsafe_code,
            reason = "napi writes the functions that Node.js calls as unsafe code"
        )]
        mod __vpa_lintframe_digests {
            use std::path::Path;

            use $crate::__private::napi;

            #[$crate::__private::napi_derive::napi]
            pub fn digest_files(
                root: String,
                store: String,
                paths: Vec<String>,
            ) -> Vec<Option<String>> {
                $crate::digests::digest_files(Path::new(&root), Path::new(&store), &paths)
            }
        }
    };
}
