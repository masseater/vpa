#[cfg(any(feature = "json", feature = "yaml"))]
pub mod data;

#[cfg(feature = "json")]
pub mod json;
#[cfg(feature = "markdown")]
pub mod markdown;
#[cfg(feature = "yaml")]
pub mod yaml;
