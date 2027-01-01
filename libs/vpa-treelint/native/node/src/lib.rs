mod fixes;
mod trees;

pub use fixes::{Fix, WrittenFixes, place_fixes};
pub use trees::{Problem, TreeFile, read_trees};

#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

vpa_lintframe::telemetry!();
