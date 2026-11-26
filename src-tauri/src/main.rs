#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().any(|argument| argument == "--mcp") {
        std::process::exit(penna_lib::mcp::run_stdio());
    }
    penna_lib::run()
}
