use std::fmt::Debug;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::Instant;

use serde::Serialize;
use serde_json::{Map, Number, Value};
use tracing::field::{Field, Visit};
use tracing::span::{Attributes, Id, Record};
use tracing::subscriber::{Interest, set_global_default};
use tracing::{Event, Metadata, Subscriber};
use tracing_subscriber::layer::{Context, Layer, SubscriberExt};
use tracing_subscriber::registry::{LookupSpan, SpanRef};

const LARGEST_EXACT_IN_JSON: u64 = (1 << 53) - 1;

const MESSAGE: &str = "message";

#[derive(Default, Serialize)]
#[serde(transparent)]
struct Fields(Map<String, Value>);

impl Fields {
    fn put(&mut self, field: &Field, value: impl Into<Value>) {
        self.0.insert(field.name().to_owned(), value.into());
    }
}

impl Visit for Fields {
    fn record_f64(&mut self, field: &Field, value: f64) {
        self.put(
            field,
            Number::from_f64(value).map_or_else(|| Value::String(value.to_string()), Value::Number),
        );
    }

    fn record_i64(&mut self, field: &Field, value: i64) {
        if value.unsigned_abs() <= LARGEST_EXACT_IN_JSON {
            self.put(field, value);
        } else {
            self.put(field, value.to_string());
        }
    }

    fn record_u64(&mut self, field: &Field, value: u64) {
        if value <= LARGEST_EXACT_IN_JSON {
            self.put(field, value);
        } else {
            self.put(field, value.to_string());
        }
    }

    fn record_bool(&mut self, field: &Field, value: bool) {
        self.put(field, value);
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        self.put(field, value);
    }

    fn record_debug(&mut self, field: &Field, value: &dyn Debug) {
        self.put(field, format!("{value:?}"));
    }
}

#[derive(Serialize)]
struct Moment {
    name: String,
    at: u64,
    attributes: Fields,
}

#[derive(Serialize)]
struct Span {
    name: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent: Option<usize>,
    start: u64,
    end: Option<u64>,
    attributes: Fields,
    events: Vec<Moment>,
}

#[derive(Default, Serialize)]
struct Recorded {
    spans: Vec<Span>,
    events: Vec<Moment>,
}

struct Recording {
    turn: u64,
    began: Instant,
    recorded: Recorded,
}

#[derive(Clone, Copy)]
struct Place {
    turn: u64,
    index: usize,
}

impl Recording {
    fn now(&self) -> u64 {
        self.began.elapsed().as_nanos() as u64
    }

    fn span(&mut self, place: Place) -> Option<&mut Span> {
        (place.turn == self.turn).then(|| &mut self.recorded.spans[place.index])
    }
}

#[derive(Default)]
struct Recorder {
    turns: u64,
    recording: Option<Recording>,
}

static IS_RECORDING: AtomicBool = AtomicBool::new(false);

static RECORDER: Mutex<Recorder> = Mutex::new(Recorder {
    turns: 0,
    recording: None,
});

static IS_INSTALLED: LazyLock<bool> =
    LazyLock::new(|| set_global_default(tracing_subscriber::registry().with(ToRecorder)).is_ok());

fn recorder() -> MutexGuard<'static, Recorder> {
    RECORDER.lock().unwrap_or_else(PoisonError::into_inner)
}

fn place_of<'registry, S: LookupSpan<'registry>>(span: &SpanRef<'registry, S>) -> Option<Place> {
    span.extensions().get::<Place>().copied()
}

struct ToRecorder;

impl<S> Layer<S> for ToRecorder
where
    S: Subscriber + for<'registry> LookupSpan<'registry>,
{
    fn register_callsite(&self, _: &'static Metadata<'static>) -> Interest {
        Interest::sometimes()
    }

    fn enabled(&self, _: &Metadata<'_>, _: Context<'_, S>) -> bool {
        IS_RECORDING.load(Ordering::Relaxed)
    }

    fn on_new_span(&self, given: &Attributes<'_>, id: &Id, context: Context<'_, S>) {
        let Some(span) = context.span(id) else {
            return;
        };
        let mut attributes = Fields::default();
        given.record(&mut attributes);
        let parent = span.parent().and_then(|parent| place_of(&parent));
        let Some(recording) = &mut recorder().recording else {
            return;
        };
        let place = Place {
            turn: recording.turn,
            index: recording.recorded.spans.len(),
        };
        let start = recording.now();
        recording.recorded.spans.push(Span {
            name: span.name(),
            parent: parent
                .filter(|parent| parent.turn == recording.turn)
                .map(|parent| parent.index),
            start,
            end: None,
            attributes,
            events: Vec::new(),
        });
        span.extensions_mut().insert(place);
    }

    fn on_record(&self, id: &Id, values: &Record<'_>, context: Context<'_, S>) {
        let Some(place) = context.span(id).and_then(|span| place_of(&span)) else {
            return;
        };
        let mut attributes = Fields::default();
        values.record(&mut attributes);
        if let Some(recording) = &mut recorder().recording
            && let Some(span) = recording.span(place)
        {
            span.attributes.0.extend(attributes.0);
        }
    }

    fn on_event(&self, event: &Event<'_>, context: Context<'_, S>) {
        let metadata = event.metadata();
        let place = context.event_span(event).and_then(|span| place_of(&span));
        let mut attributes = Fields::default();
        event.record(&mut attributes);
        let name = match attributes.0.remove(MESSAGE) {
            Some(Value::String(message)) => message,
            _ => metadata.name().to_owned(),
        };
        attributes.0.extend([
            ("level".to_owned(), Value::from(metadata.level().as_str())),
            ("target".to_owned(), Value::from(metadata.target())),
        ]);
        if let Some(recording) = &mut recorder().recording {
            let moment = Moment {
                name,
                at: recording.now(),
                attributes,
            };
            match place.and_then(|place| recording.span(place)) {
                Some(span) => span.events.push(moment),
                None => recording.recorded.events.push(moment),
            }
        }
    }

    fn on_close(&self, id: Id, context: Context<'_, S>) {
        let Some(place) = context.span(&id).and_then(|span| place_of(&span)) else {
            return;
        };
        if let Some(recording) = &mut recorder().recording {
            let end = recording.now();
            if let Some(span) = recording.span(place) {
                span.end = Some(end);
            }
        }
    }
}

pub fn record() -> Result<(), String> {
    if !*IS_INSTALLED {
        return Err("another subscriber of tracing is installed in this addon".to_owned());
    }
    let mut recorder = recorder();
    recorder.turns += 1;
    recorder.recording = Some(Recording {
        turn: recorder.turns,
        began: Instant::now(),
        recorded: Recorded::default(),
    });
    IS_RECORDING.store(true, Ordering::Relaxed);
    Ok(())
}

pub fn take() -> Result<String, String> {
    IS_RECORDING.store(false, Ordering::Relaxed);
    let recorded = recorder()
        .recording
        .take()
        .map_or_else(Recorded::default, |mut recording| {
            let end = recording.now();
            for span in &mut recording.recorded.spans {
                span.end.get_or_insert(end);
            }
            recording.recorded
        });
    serde_json::to_string(&recorded).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use std::panic::{AssertUnwindSafe, catch_unwind};
    use std::sync::{Mutex, PoisonError};
    use std::thread;

    use serde_json::{Value, json};
    use tracing::{info_span, warn};

    use super::{record, take};

    fn recorded(call: impl FnOnce()) -> Value {
        static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
        let _alone = ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner);
        record().expect("a recording");
        let _ = catch_unwind(AssertUnwindSafe(call));
        serde_json::from_str(&take().expect("spans")).expect("JSON")
    }

    fn named<'taken>(taken: &'taken Value, name: &str) -> &'taken Value {
        taken["spans"]
            .as_array()
            .expect("a list of spans")
            .iter()
            .find(|span| span["name"] == name)
            .expect("the span")
    }

    fn parent_of<'taken>(taken: &'taken Value, name: &str) -> Option<&'taken Value> {
        let parent = named(taken, name)["parent"].as_u64()?;
        Some(&taken["spans"][parent as usize]["name"])
    }

    #[test]
    fn a_span_belongs_to_the_one_around_it_or_to_the_one_it_is_given() {
        let taken = recorded(|| {
            let outer = info_span!("outer");
            let _entered = outer.enter();
            info_span!("inner").in_scope(|| drop(info_span!("innermost")));
            thread::scope(|threads| {
                threads.spawn(|| {
                    info_span!(parent: &outer, "given")
                        .in_scope(|| drop(info_span!("below given")));
                    drop(info_span!("alone"));
                });
            });
        });
        assert_eq!(parent_of(&taken, "outer"), None);
        assert_eq!(parent_of(&taken, "inner"), Some(&json!("outer")));
        assert_eq!(parent_of(&taken, "innermost"), Some(&json!("inner")));
        assert_eq!(parent_of(&taken, "given"), Some(&json!("outer")));
        assert_eq!(parent_of(&taken, "below given"), Some(&json!("given")));
        assert_eq!(parent_of(&taken, "alone"), None);
        for (index, span) in taken["spans"].as_array().into_iter().flatten().enumerate() {
            let around = span["parent"].as_u64().map_or(span, |parent| {
                assert!(parent < index as u64, "a parent comes before its children");
                &taken["spans"][parent as usize]
            });
            let place = |span: &Value| (span["start"].as_u64(), span["end"].as_u64());
            let ((start, end), (from, to)) = (place(span), place(around));
            assert!(
                start <= end && from <= start && end <= to,
                "{span} in {around}"
            );
        }
    }

    #[test]
    fn an_attribute_keeps_the_type_that_json_can_hold() {
        let taken = recorded(|| {
            let span = info_span!(
                "typed",
                text = "a",
                yes = true,
                negative = -3,
                exact = 9_007_199_254_740_991_u64,
                large = u64::MAX,
                low = i64::MIN,
                half = 0.5,
                endless = f64::INFINITY,
                shown = ?["a"],
                "code.file.path" = %"a.md",
                late = tracing::field::Empty,
            );
            span.record("late", 2);
        });
        assert_eq!(
            named(&taken, "typed")["attributes"],
            json!({
                "text": "a",
                "yes": true,
                "negative": -3,
                "exact": 9_007_199_254_740_991_u64,
                "large": "18446744073709551615",
                "low": "-9223372036854775808",
                "half": 0.5,
                "endless": "inf",
                "shown": "[\"a\"]",
                "code.file.path": "a.md",
                "late": 2,
            })
        );
    }

    #[test]
    fn an_event_belongs_to_its_span_or_stands_alone() {
        let taken = recorded(|| {
            warn!(rule = "a", "outside {}", 1);
            info_span!("around").in_scope(|| warn!(rule = "b", "inside"));
        });
        let told = |event: &Value| (event["name"].clone(), event["attributes"].clone());
        let attributes =
            |rule: &str| json!({ "rule": rule, "level": "WARN", "target": module_path!() });
        let inside = named(&taken, "around");
        assert_eq!(
            told(&inside["events"][0]),
            (json!("inside"), attributes("b"))
        );
        assert_eq!(
            told(&taken["events"][0]),
            (json!("outside 1"), attributes("a"))
        );
        assert!(inside["events"][0]["at"].as_u64() >= inside["start"].as_u64());
        assert!(inside["events"][0]["at"].as_u64() <= inside["end"].as_u64());
    }

    #[test]
    fn a_panic_ends_its_spans_and_the_next_recording_begins_empty() {
        let first = recorded(|| {
            let _entered = info_span!("broken").entered();
            panic!("in the middle");
        });
        assert!(named(&first, "broken")["end"].is_u64());
        let second = recorded(|| drop(info_span!("whole")));
        assert_eq!(parent_of(&second, "whole"), None);
        assert!(
            second["spans"]
                .as_array()
                .is_some_and(|spans| spans.iter().all(|span| span["name"] != "broken"))
        );
    }

    #[test]
    fn a_span_that_outlives_its_recording_ends_with_it() {
        let mut kept = None;
        let first = recorded(|| kept = Some(info_span!("kept", late = tracing::field::Empty)));
        assert!(named(&first, "kept")["end"].is_u64());
        let second = recorded(|| {
            let kept = kept.take().expect("the span");
            drop(info_span!("first of the second"));
            kept.record("late", 1);
            kept.in_scope(|| warn!("told late"));
            drop(info_span!(parent: &kept, "below kept"));
        });
        assert_eq!(
            named(&second, "first of the second")["attributes"],
            json!({})
        );
        assert_eq!(parent_of(&second, "below kept"), None);
        assert_eq!(second["events"][0]["name"], "told late");
    }

    #[test]
    fn nothing_is_recorded_before_a_recording_begins() {
        let taken = recorded(|| ());
        assert_eq!(taken["events"], json!([]));
        drop(info_span!("unheard"));
        let next = recorded(|| ());
        assert!(
            next["spans"]
                .as_array()
                .is_some_and(|spans| spans.iter().all(|span| span["name"] != "unheard"))
        );
    }
}
