
cargo: $(wildcard crates/*/src/*.rs crates/*/src/*/*.rs)
	@echo "Building with cargo and including templates in executable..."
	RUSTFLAGS="" cargo build --release -p ck3_history_extractor --features internal

debug: $(wildcard crates/*/src/*.rs crates/*/src/*/*.rs)
	@echo "Building with cargo in debug mode..."
	cargo build -p ck3_history_extractor

check: $(wildcard crates/*/src/*.rs crates/*/src/*/*.rs)
	@echo "Checking with cargo..."
	cargo test --verbose

doc: $(wildcard crates/*/src/*.rs crates/*/src/*/*.rs)
	@echo "Building documentation..."
	cargo doc --document-private-items -p ck3_history_extractor

dependencies:
	@echo "Installing dependencies..."
	sudo dnf install rustup rust-src cmake fontconfig-devel

crosscompile:
	@echo "Setting up cross-compilation..."
	rustup target add x86_64-pc-windows-gnu
	sudo dnf install mingw64-gcc

windows: $(wildcard crates/*/src/*.rs crates/*/src/*/*.rs)
	@echo "Building for Windows..."
	RUSTFLAGS="" cargo build --target x86_64-pc-windows-gnu --release -p ck3_history_extractor --features internal

clean:
	@echo "Cleaning up..."
	cargo clean

fmt:
	@echo "Formatting code..."
	cargo fmt
