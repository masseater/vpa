use std::collections::BTreeMap;
use std::fmt::Debug;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, Once, PoisonError};
use std::time::Instant;

use serde::Serialize;
use serde_json::Value;
use tracing::Subscriber;
use tracing::field::{Field, Visit};
use tracing::span::{Attributes, Id, Record};
use tracing_subscriber::filter::LevelFilter;
use tracing_subscriber::layer::{Context, Layer, SubscriberExt};
use tracing_subscriber::registry::LookupSpan;

#[derive(Debug, Default)]
struct Fields(BTreeMap<&'static str, Value>);

impl Visit for Fields {
    fn record_debug(&mut self, field: &Field, value: &dyn Debug) {
        self.0.insert(field.name(), format!("{value:?}").into());
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        self.0.insert(field.name(), value.into());
    }

    fn record_bool(&mut self, field: &Field, value: bool) {
        self.0.insert(field.name(), value.into());
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        self.0.insert(field.name(), value.into());
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        self.0.insert(field.name(), value.into());
    }

    fn record_f64(&mut self, field: &Field, value: f64) {
        self.0.insert(field.name(), value.into());
    }
}

#[derive(Debug)]
struct Open {
    id: u64,
    parent: Option<u64>,
    started: Instant,
    fields: Fields,
}

#[derive(Debug, Serialize)]
struct Closed {
    id: u64,
    parent: Option<u64>,
    name: &'static str,
    start: u64,
    end: u64,
    attributes: BTreeMap<&'static str, Value>,
}

#[derive(Debug)]
struct Recording {
    origin: Instant,
    spans: Vec<Closed>,
}

impl Recording {
    fn nanos(&self, at: Instant) -> u64 {
        u64::try_from(at.saturating_duration_since(self.origin).as_nanos()).unwrap_or(u64::MAX)
    }
}

static RECORDING: Mutex<Option<Recording>> = Mutex::new(None);

fn recording() -> MutexGuard<'static, Option<Recording>> {
    RECORDING.lock().unwrap_or_else(PoisonError::into_inner)
}

static NEXT_ID: AtomicU64 = AtomicU64::new(0);

struct Recorder;

impl<S: Subscriber + for<'span> LookupSpan<'span>> Layer<S> for Recorder {
    fn on_new_span(&self, attributes: &Attributes<'_>, id: &Id, context: Context<'_, S>) {
        let Some(span) = context.span(id) else {
            return;
        };
        let mut fields = Fields::default();
        attributes.record(&mut fields);
        let parent = span
            .parent()
            .and_then(|parent| parent.extensions().get::<Open>().map(|open| open.id));
        span.extensions_mut().insert(Open {
            id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
            parent,
            started: Instant::now(),
            fields,
        });
    }

    fn on_record(&self, id: &Id, values: &Record<'_>, context: Context<'_, S>) {
        if let Some(span) = context.span(id)
            && let Some(open) = span.extensions_mut().get_mut::<Open>()
        {
            values.record(&mut open.fields);
        }
    }

    fn on_close(&self, id: Id, context: Context<'_, S>) {
        let ended = Instant::now();
        let Some(span) = context.span(&id) else {
            return;
        };
        let Some(open) = span.extensions_mut().remove::<Open>() else {
            return;
        };
        if let Some(recording) = recording().as_mut() {
            let closed = Closed {
                id: open.id,
                parent: open.parent,
                name: span.name(),
                start: recording.nanos(open.started),
                end: recording.nanos(ended),
                attributes: open.fields.0,
            };
            recording.spans.push(closed);
        }
    }
}

pub fn start() {
    static INSTALLED: Once = Once::new();
    INSTALLED.call_once(|| {
        let _ = tracing::subscriber::set_global_default(
            tracing_subscriber::registry()
                .with(LevelFilter::INFO)
                .with(Recorder),
        );
    });
    *recording() = Some(Recording {
        origin: Instant::now(),
        spans: Vec::new(),
    });
}

pub fn take() -> Result<String, String> {
    let mut spans = recording()
        .take()
        .map_or_else(Vec::new, |recording| recording.spans);
    spans.sort_unstable_by_key(|span| span.id);
    serde_json::to_string(&spans).map_err(|error| error.to_string())
}

#[macro_export]
macro_rules! telemetry {
    () => {
        #[expect(
            unsafe_code,
            reason = "napi writes the functions that Node.js calls as unsafe code"
        )]
        mod __vpa_lintframe_telemetry {
            use $crate::__private::napi;

            #[$crate::__private::napi_derive::napi]
            pub fn start_spans() {
                $crate::telemetry::start();
            }

            #[$crate::__private::napi_derive::napi]
            pub fn take_spans() -> napi::Result<String> {
                $crate::telemetry::take().map_err(napi::Error::from_reason)
            }
        }
    };
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use tracing::{debug_span, field::Empty, info_span};

    use super::{start, take};

    fn names(spans: &[Value]) -> Vec<&str> {
        spans
            .iter()
            .filter_map(|span| span["name"].as_str())
            .collect()
    }

    #[test]
    fn spans_keep_their_tree_order_times_and_attributes() {
        let taken = || serde_json::from_str::<Vec<Value>>(&take().unwrap()).unwrap();
        info_span!("before the start").in_scope(|| ());
        start();
        info_span!("dropped by the next start").in_scope(|| ());
        start();
        let root = info_span!("root", files = 2, ratio = 0.5, traced = true, found = Empty);
        std::thread::scope(|scope| {
            for path in ["a.md", "b.md"] {
                let root = &root;
                scope.spawn(move || {
                    let _entered = root.enter();
                    debug_span!("inside a dependency").in_scope(|| {
                        info_span!("file", path, shown = ?Some(path)).in_scope(|| ());
                    });
                });
            }
        });
        root.record("found", -1);
        let open = info_span!("still open");
        drop(root);

        let spans = taken();
        assert_eq!(names(&spans), ["root", "file", "file"]);
        assert_eq!(spans[0]["parent"], Value::Null);
        assert_eq!(
            spans[0]["attributes"],
            json!({ "files": 2, "ratio": 0.5, "traced": true, "found": -1 })
        );
        for file in &spans[1..] {
            assert_eq!(file["parent"], spans[0]["id"]);
            let path = file["attributes"]["path"].as_str().unwrap();
            assert_eq!(file["attributes"]["shown"], format!("Some({path:?})"));
            assert!(spans[0]["start"].as_u64() <= file["start"].as_u64());
            assert!(file["start"].as_u64() <= file["end"].as_u64());
            assert!(file["end"].as_u64() <= spans[0]["end"].as_u64());
        }

        drop(open);
        assert_eq!(names(&taken()), [""; 0]);
    }
}
