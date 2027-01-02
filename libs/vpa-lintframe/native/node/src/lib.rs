use vpa_lintframe::languages::json::Json;
use vpa_lintframe::languages::markdown::Markdown;
use vpa_lintframe::languages::yaml::Yaml;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

vpa_lintframe::digests!();
vpa_lintframe::telemetry!();
vpa_lintframe::languages!(Json, Yaml, Markdown);
