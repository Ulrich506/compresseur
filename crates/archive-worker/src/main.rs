//! Worker de Project Archive.
//!
//! * sans argument : exécute UNE opération décrite par un message `start_job`
//!   lu sur stdin, puis se termine ;
//! * `--service --data-dir <dossier>` : répond aux requêtes de persistance.
//!
//! stdout ne porte que le protocole JSON Lines, stderr que des diagnostics.
//! Codes de sortie : 0 réussite, 1 échec, 2 erreur de protocole, 3 annulation.
//! Le protocole complet est décrit dans docs/PROTOCOL.md.

mod job;
mod protocol;
mod service;

use std::path::PathBuf;
use std::process::ExitCode;

pub const EXIT_FAILED: u8 = 1;
pub const EXIT_PROTOCOL: u8 = 2;
pub const EXIT_CANCELLED: u8 = 3;

fn main() -> ExitCode {
    // Le message de panique peut citer des données : seul le lieu est journalisé.
    std::panic::set_hook(Box::new(|info| {
        let place = info.location().map_or_else(|| "?".into(), ToString::to_string);
        eprintln!("panique interne : {place}");
    }));
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        [] => job::run(),
        ["--service", "--data-dir", dir] => service::run(&PathBuf::from(dir)),
        ["--version"] => {
            println!("{}", env!("CARGO_PKG_VERSION"));
            ExitCode::SUCCESS
        }
        _ => {
            eprintln!("usage : archive-worker [--service --data-dir <dossier> | --version]");
            ExitCode::from(EXIT_PROTOCOL)
        }
    }
}
