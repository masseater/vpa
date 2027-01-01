use vpa_treelint::json::Json;
use vpa_treelint::markdown::Markdown;
use vpa_treelint::yaml::Yaml;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

vpa_lintframe::telemetry!();
vpa_lintframe::languages!(Json, Yaml, Markdown);
