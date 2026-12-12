/// A submodule that provides the intermediate parsing interface for the save file.
/// The parser uses [GameObject](game_object::GameObject) to store the parsed data.
pub mod game_object;
pub use game_object::{
    GameId, GameObjectArray, GameObjectMap, GameString, SaveFileObject, SaveFileValue,
};

/// A submodule that provides the [SaveFile] object, which is used to store the entire save file.
mod save_file;
pub use save_file::{SaveFile, SaveFileError};

/// A submodule that provides the [Section] object, which is used to store the parsed data of a section of the save file.
mod section;
pub use section::Section;
