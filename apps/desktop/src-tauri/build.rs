fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/window_fill.m");
        cc::Build::new().file("src/window_fill.m").compile("lineae_window_fill");
    }
    tauri_build::build()
}
