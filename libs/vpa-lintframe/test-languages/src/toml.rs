use vpa_lintframe::tree::SyntaxError;

const MOST_BRACKETS: usize = 250;

fn refuse_deep(raw: &str) -> Result<(), SyntaxError> {
    match raw.match_indices('[').nth(MOST_BRACKETS) {
        None => Ok(()),
        Some((at, _)) => Err(SyntaxError {
            at,
            message: "The file has too many brackets".to_owned(),
        }),
    }
}

vpa_lintframe::tree_sitter!(pub Toml, "toml", ["toml"], tree_sitter_toml_ng::LANGUAGE, before: refuse_deep);
