use std::path::Path;

fn main() {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR")).join("../package.json");
    println!("cargo::rerun-if-changed={}", manifest.display());
    let text =
        std::fs::read_to_string(&manifest).expect("the crate sits in the vpa-lintframe package");
    let package: serde_json::Value = serde_json::from_str(&text).expect("package.json is JSON");
    let version = package["version"]
        .as_str()
        .expect("package.json has a version");
    println!("cargo::rustc-env=VPA_LINTFRAME_VERSION={version}");
}
