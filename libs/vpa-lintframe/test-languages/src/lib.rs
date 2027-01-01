pub mod code;
pub mod ini;
pub mod rules;
pub mod toml;

use code::Code;
use ini::Ini;
use rules::{HttpsOnly, OneSection};
use toml::Toml;

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

vpa_lintframe::telemetry!();
vpa_lintframe::languages!(Toml, Code, Ini);
vpa_lintframe::plugin!(HttpsOnly, OneSection);
