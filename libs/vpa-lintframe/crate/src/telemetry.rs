use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};

use opentelemetry::propagation::TextMapPropagator;
use opentelemetry::trace::TracerProvider as _;
use opentelemetry_otlp::SpanExporter as OtlpExporter;
use opentelemetry_sdk::Resource;
use opentelemetry_sdk::error::{OTelSdkError, OTelSdkResult};
use opentelemetry_sdk::propagation::TraceContextPropagator;
use opentelemetry_sdk::trace::{SdkTracerProvider, SpanData, SpanExporter};
use tokio::runtime::{Builder, Runtime};
use tracing_opentelemetry::OpenTelemetrySpanExt;
use tracing_subscriber::layer::SubscriberExt;

const TARGET_KEYS: [&str; 5] = [
    "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT",
    "OTEL_EXPORTER_OTLP_ENDPOINT",
    "OTEL_EXPORTER_OTLP_TRACES_PROTOCOL",
    "OTEL_EXPORTER_OTLP_PROTOCOL",
    "OTEL_TRACES_EXPORTER",
];

type Target = [Option<String>; 5];

fn env(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .filter(|value| !value.trim().is_empty())
}

fn target() -> Option<Target> {
    let disabled =
        env("OTEL_SDK_DISABLED").is_some_and(|value| value.trim().eq_ignore_ascii_case("true"));
    let target = TARGET_KEYS.map(env);
    let endpoint = target[0].is_some() || target[1].is_some();
    let none = target[4].as_deref().is_some_and(|value| {
        value
            .split(',')
            .any(|part| part.trim().eq_ignore_ascii_case("none"))
    });
    (endpoint && !disabled && !none).then_some(target)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Protocol {
    Grpc,
    HttpProtobuf,
}

fn protocol_of(target: &Target) -> Option<Protocol> {
    let [_, _, traces_protocol, protocol, _] = target;
    match traces_protocol.as_deref().or(protocol.as_deref()) {
        None | Some("http/protobuf") => Some(Protocol::HttpProtobuf),
        Some("grpc") => Some(Protocol::Grpc),
        Some(_) => None,
    }
}

static RUNTIME: OnceLock<Option<Runtime>> = OnceLock::new();

fn runtime() -> Option<&'static Runtime> {
    RUNTIME
        .get_or_init(|| {
            Builder::new_multi_thread()
                .worker_threads(1)
                .thread_name("vpa-lintframe-telemetry")
                .enable_all()
                .build()
                .ok()
        })
        .as_ref()
}

#[derive(Debug)]
struct Exporter {
    otlp: OtlpExporter,
    runtime: Option<&'static Runtime>,
}

impl Exporter {
    async fn export(self: Arc<Self>, batch: Vec<SpanData>) -> OTelSdkResult {
        let Some(runtime) = self.runtime else {
            return self.otlp.export(batch).await;
        };
        runtime
            .spawn(async move { self.otlp.export(batch).await })
            .await
            .unwrap_or_else(|error| Err(OTelSdkError::InternalFailure(error.to_string())))
    }
}

fn exporter_for(target: &Target, resource: Option<&Resource>) -> Option<Exporter> {
    let (otlp, runtime) = match protocol_of(target)? {
        Protocol::Grpc => {
            let runtime = runtime()?;
            let _entered = runtime.enter();
            (OtlpExporter::builder().with_tonic().build(), Some(runtime))
        }
        Protocol::HttpProtobuf => (OtlpExporter::builder().with_http().build(), None),
    };
    let mut otlp = otlp.ok()?;
    if let Some(resource) = resource {
        otlp.set_resource(resource);
    }
    Some(Exporter { otlp, runtime })
}

#[derive(Debug, Default)]
struct Current {
    target: Option<Target>,
    exporter: Option<Arc<Exporter>>,
    resource: Option<Resource>,
}

#[derive(Debug, Clone, Default)]
struct Switching(Arc<Mutex<Current>>);

impl Switching {
    fn current(&self) -> std::sync::MutexGuard<'_, Current> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn point_at(&self, wanted: Option<Target>) {
        let mut current = self.current();
        if current.target == wanted {
            return;
        }
        current.exporter = wanted
            .as_ref()
            .and_then(|target| exporter_for(target, current.resource.as_ref()))
            .map(Arc::new);
        current.target = wanted;
    }

    fn exporting(&self) -> bool {
        self.current().exporter.is_some()
    }
}

impl SpanExporter for Switching {
    fn export(
        &self,
        batch: Vec<SpanData>,
    ) -> impl std::future::Future<Output = OTelSdkResult> + Send {
        let exporter = self.current().exporter.clone();
        async move {
            match exporter {
                Some(exporter) => exporter.export(batch).await,
                None => Ok(()),
            }
        }
    }

    fn set_resource(&mut self, resource: &Resource) {
        let mut current = self.current();
        current.resource = Some(resource.clone());
        if let Some(exporter) = current.exporter.as_mut().and_then(Arc::get_mut) {
            exporter.otlp.set_resource(resource);
        }
    }
}

struct Telemetry {
    provider: SdkTracerProvider,
    switching: Switching,
}

static TELEMETRY: OnceLock<Option<Telemetry>> = OnceLock::new();

fn start(service: &'static str, version: &'static str) -> Option<Telemetry> {
    let resource = init_tracing_opentelemetry::resource::DetectResource::default()
        .with_fallback_service_name(service)
        .with_fallback_service_version(version)
        .build();
    let switching = Switching::default();
    let provider = SdkTracerProvider::builder()
        .with_resource(resource)
        .with_batch_exporter(switching.clone())
        .build();
    let layer = tracing_opentelemetry::layer().with_tracer(provider.tracer(service));
    tracing::subscriber::set_global_default(tracing_subscriber::registry().with(layer)).ok()?;
    Some(Telemetry {
        provider,
        switching,
    })
}

fn started() -> Option<&'static Telemetry> {
    TELEMETRY.get().and_then(Option::as_ref)
}

pub fn init(service: &'static str, version: &'static str) {
    let wanted = target();
    let telemetry = match TELEMETRY.get() {
        Some(telemetry) => telemetry.as_ref(),
        None if wanted.is_some() => TELEMETRY.get_or_init(|| start(service, version)).as_ref(),
        None => None,
    };
    if let Some(telemetry) = telemetry {
        telemetry.switching.point_at(wanted);
    }
}

pub fn adopt(span: &tracing::Span, traceparent: Option<&str>) {
    let Some(traceparent) = traceparent else {
        return;
    };
    if !started().is_some_and(|telemetry| telemetry.switching.exporting()) {
        return;
    }
    let carrier = HashMap::from([("traceparent".to_owned(), traceparent.to_owned())]);
    let context = TraceContextPropagator::new().extract(&carrier);
    let _ = span.set_parent(context);
}

pub fn flush() {
    if let Some(telemetry) = started() {
        let _ = telemetry.provider.force_flush();
    }
}

#[cfg(test)]
mod tests {
    use opentelemetry::trace::{Tracer as _, TracerProvider as _};
    use opentelemetry_sdk::trace::SdkTracerProvider;

    use super::{Protocol, Switching, Target, protocol_of};

    const UNREACHABLE: &str = "http://127.0.0.1:1";

    fn target(endpoint: &str, protocol: Option<&str>) -> Target {
        [
            None,
            Some(endpoint.to_owned()),
            None,
            protocol.map(str::to_owned),
            None,
        ]
    }

    #[test]
    fn a_port_that_starts_with_4317_is_sent_http_protobuf() {
        assert_eq!(
            protocol_of(&target("http://127.0.0.1:43171", None)),
            Some(Protocol::HttpProtobuf)
        );
    }

    #[test]
    fn only_the_protocol_variable_chooses_grpc() {
        assert_eq!(
            protocol_of(&target("http://127.0.0.1:4317", Some("grpc"))),
            Some(Protocol::Grpc)
        );
        assert_eq!(protocol_of(&target(UNREACHABLE, Some("http/json"))), None);
    }

    fn export_one_span(protocol: Option<&str>) {
        let switching = Switching::default();
        switching.point_at(Some(target(UNREACHABLE, protocol)));
        assert!(switching.exporting());
        let provider = SdkTracerProvider::builder()
            .with_batch_exporter(switching)
            .build();
        drop(provider.tracer("vpa-lintframe-test").start("span"));
        let _ = provider.force_flush();
        let _ = provider.shutdown();
    }

    #[test]
    fn grpc_exports_from_a_thread_without_a_tokio_runtime() {
        export_one_span(Some("grpc"));
    }

    #[test]
    fn http_protobuf_exports_from_a_thread_without_a_tokio_runtime() {
        export_one_span(None);
    }
}
