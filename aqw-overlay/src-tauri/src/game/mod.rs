//! Plain logic with no Tauri dependency, so it can be tested on its own.
pub mod builds;
pub mod cards;
pub mod guides;
pub mod import;
pub mod items;
pub mod query;
pub mod quest_read;
pub mod wiki_clean;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod builds_tests;
#[cfg(test)]
mod guides_tests;
#[cfg(test)]
mod items_tests;
#[cfg(test)]
mod cards_tests;
#[cfg(test)]
mod quest_read_tests;
