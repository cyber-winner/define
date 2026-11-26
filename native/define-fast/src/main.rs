mod ast;

use std::env;
use std::fs::{self, File};
use std::io::{self, BufReader, Read};
use std::process::{Command, ExitCode};

fn strip_ansi(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == 0x1b {
            i += 1;
            if i < bytes.len() && bytes[i] == b'[' {
                i += 1;
                while i < bytes.len() && !(0x40..=0x7e).contains(&bytes[i]) {
                    i += 1;
                }
                if i < bytes.len() {
                    i += 1;
                }
                continue;
            } else if i < bytes.len() && bytes[i] == b']' {
                i += 1;
                while i < bytes.len() {
                    if bytes[i] == 0x07 {
                        i += 1;
                        break;
                    }
                    if bytes[i] == 0x1b && i + 1 < bytes.len() && bytes[i + 1] == b'\\' {
                        i += 2;
                        break;
                    }
                    i += 1;
                }
                continue;
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn is_spinner_or_pass(trimmed: &str) -> (bool, bool) {
    let lower = trimmed.to_ascii_lowercase();
    let spinner = trimmed.starts_with(['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'])
        || lower.starts_with("downloading ")
        || lower.starts_with("resolving ")
        || lower.starts_with("fetching ")
        || lower.starts_with("extracting ")
        || lower.starts_with("progress:");
    let pass = lower.starts_with("pass ")
        || trimmed.starts_with("✓ ")
        || trimmed.starts_with("✔ ")
        || (lower.starts_with("ok ") && !lower.contains("fail"))
        || lower.ends_with("... ok");
    (spinner, pass)
}

fn is_error_line(line: &str) -> bool {
    let lower = line.to_ascii_lowercase();
    lower.contains("fail")
        || lower.contains("error")
        || lower.contains("err!")
        || lower.contains("exception")
        || lower.contains("traceback")
        || lower.contains("assertionerror")
        || lower.contains("panic:")
        || lower.contains("fatal:")
        || line.contains('✗')
        || line.contains('✖')
}

pub fn condense_text(raw: &str, command: &str, exit_code: i32, max_lines: usize) -> String {
    let clean = strip_ansi(raw).replace("\r\n", "\n");
    let mut lines: Vec<String> = Vec::new();
    for raw_line in clean.split('\n') {
        let stripped = raw_line.strip_suffix('\r').unwrap_or(raw_line);
        let final_seg = stripped.rsplit('\r').next().unwrap_or("");
        let trimmed = final_seg.trim_end();
        let (spinner, _) = is_spinner_or_pass(trimmed.trim_start());
        if spinner {
            continue;
        }
        lines.push(trimmed.to_string());
    }

    let raw_count = lines.len();
    let cmd_lower = command.to_ascii_lowercase();
    let is_diff = cmd_lower.contains("git diff")
        || cmd_lower.contains("git --no-pager diff")
        || lines.iter().any(|l| l.starts_with("diff --git "));
    let is_test = cmd_lower.contains("test")
        || cmd_lower.contains("pytest")
        || cmd_lower.contains("vitest")
        || cmd_lower.contains("jest");

    let mut out: Vec<String> = Vec::new();
    if is_diff {
        let mut skip_lock = false;
        for line in &lines {
            if line.starts_with("diff --git ") {
                let is_lock = line.contains("package-lock.json")
                    || line.contains("yarn.lock")
                    || line.contains("pnpm-lock.yaml")
                    || line.contains("Cargo.lock")
                    || line.contains("uv.lock")
                    || line.contains(".min.js")
                    || line.contains(".map");
                if is_lock {
                    skip_lock = true;
                    out.push(format!("{line} [generated/lockfile hunk omitted]"));
                    continue;
                }
                skip_lock = false;
            }
            if skip_lock || line.starts_with("index ") || line.starts_with("similarity index ") {
                continue;
            }
            out.push(line.clone());
        }
    } else if is_test {
        let mut collapsed_pass = 0usize;
        let mut err_ctx = 0usize;
        for line in &lines {
            let t = line.trim();
            if t.is_empty() {
                continue;
            }
            let (_, pass) = is_spinner_or_pass(t);
            if exit_code == 0 {
                if pass {
                    collapsed_pass += 1;
                    continue;
                }
                let lower = t.to_ascii_lowercase();
                if lower.contains("test") || lower.contains("passed") || lower.contains("ok") || lower.contains("warn") {
                    out.push(line.clone());
                }
            } else {
                if pass && err_ctx == 0 {
                    collapsed_pass += 1;
                    continue;
                }
                if is_error_line(line) {
                    err_ctx = 10;
                    out.push(line.clone());
                } else if err_ctx > 0 {
                    err_ctx -= 1;
                    out.push(line.clone());
                } else if t.to_ascii_lowercase().contains("test") || t.to_ascii_lowercase().contains("failed") {
                    out.push(line.clone());
                }
            }
        }
        if collapsed_pass > 0 {
            let tag = if exit_code == 0 {
                format!("PASS ({collapsed_pass} passing lines collapsed)")
            } else {
                format!("[{collapsed_pass} passing lines omitted]")
            };
            out.insert(0, tag);
        }
        if out.is_empty() {
            out = lines.into_iter().filter(|l| !l.trim().is_empty()).collect();
        }
    } else {
        // Generic deduplication
        let mut prev: Option<String> = None;
        let mut repeats = 0usize;
        for line in lines {
            if prev.as_deref() == Some(line.as_str()) && !line.trim().is_empty() {
                repeats += 1;
                continue;
            }
            if repeats > 0 {
                out.push(format!("  ... (repeated {repeats} more times)"));
                repeats = 0;
            }
            prev = Some(line.clone());
            out.push(line);
        }
        if repeats > 0 {
            out.push(format!("  ... (repeated {repeats} more times)"));
        }
    }

    if out.len() > max_lines && max_lines >= 10 {
        let head = (max_lines * 4) / 10;
        let tail = max_lines.saturating_sub(head + 1);
        let omitted = out.len().saturating_sub(head + tail);
        let mut trimmed = out[..head].to_vec();
        trimmed.push(format!("... [{omitted} lines condensed] ..."));
        trimmed.extend_from_slice(&out[out.len() - tail..]);
        out = trimmed;
    }

    let body = out.join("\n").trim().to_string();
    let out_count = if body.is_empty() { 0 } else { body.lines().count() };
    let display = if body.is_empty() { "(no output)".to_string() } else { body };
    if raw_count > out_count + 3 {
        let saved = raw.len().saturating_sub(display.len()) / 4;
        format!("{display}\n[condensed: {raw_count} -> {out_count} lines (~{saved} tok saved), exit={exit_code}]")
    } else {
        format!("{display}\n[exit={exit_code}]")
    }
}

fn count_lines(path: &str) -> io::Result<(usize, u64)> {
    let file = File::open(path)?;
    let bytes = file.metadata()?.len();
    let mut reader = BufReader::new(file);
    let mut count = 0usize;
    let mut buf = [0u8; 8192];
    let mut last_byte = b'\n';
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        for &b in &buf[..n] {
            if b == b'\n' {
                count += 1;
            }
        }
        last_byte = buf[n - 1];
    }
    if bytes > 0 && last_byte != b'\n' {
        count += 1;
    }
    Ok((count.max(1), bytes))
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        eprintln!("Usage: define-fast <condense|run|count-lines> ...");
        return ExitCode::from(2);
    }

    match args[1].as_str() {
        "ast" => {
            if args.len() < 3 {
                return ExitCode::from(2);
            }
            let filename = &args[2];
            let max_sym = args.get(3).and_then(|s| s.parse().ok()).unwrap_or(80usize);
            let mut src = String::new();
            if filename == "-" {
                let _ = io::stdin().read_to_string(&mut src);
                let hint = args.get(4).map(String::as_str).unwrap_or("input.rs");
                println!("{}", ast::result_to_json(&ast::parse_source(hint, &src, max_sym)));
            } else {
                match fs::read_to_string(filename) {
                    Ok(content) => {
                        println!("{}", ast::result_to_json(&ast::parse_source(filename, &content, max_sym)));
                    }
                    Err(e) => {
                        eprintln!("{e}");
                        return ExitCode::from(1);
                    }
                }
            }
            ExitCode::SUCCESS
        }
        "ast-batch" => {
            let mut raw = String::new();
            let _ = io::stdin().read_to_string(&mut raw);
            let paths = ast::parse_json_string_array(&raw);
            println!("{}", ast::parse_batch_paths(&paths, 60));
            ExitCode::SUCCESS
        }
        "count-lines" => {
            if args.len() < 3 {
                return ExitCode::from(2);
            }
            match count_lines(&args[2]) {
                Ok((lines, bytes)) => {
                    println!("{{\"lines\":{lines},\"bytes\":{bytes}}}");
                    ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("{e}");
                    ExitCode::from(1)
                }
            }
        }
        "condense" => {
            let mut exit_code = 0i32;
            let mut cmd = String::new();
            let mut max_lines = 80usize;
            let mut i = 2;
            while i < args.len() {
                match args[i].as_str() {
                    "--exit" if i + 1 < args.len() => {
                        exit_code = args[i + 1].parse().unwrap_or(0);
                        i += 2;
                    }
                    "--cmd" if i + 1 < args.len() => {
                        cmd = args[i + 1].clone();
                        i += 2;
                    }
                    "--max-lines" if i + 1 < args.len() => {
                        max_lines = args[i + 1].parse().unwrap_or(80);
                        i += 2;
                    }
                    _ => i += 1,
                }
            }
            let mut raw = String::new();
            let _ = io::stdin().read_to_string(&mut raw);
            println!("{}", condense_text(&raw, &cmd, exit_code, max_lines));
            ExitCode::SUCCESS
        }
        "run" => {
            let cmd_parts: Vec<&str> = args[2..]
                .iter()
                .skip_while(|s| *s == "--")
                .map(String::as_str)
                .collect();
            if cmd_parts.is_empty() {
                return ExitCode::from(2);
            }
            let full_cmd = cmd_parts.join(" ");
            #[cfg(windows)]
            let output = Command::new("cmd").args(["/d", "/c", &full_cmd]).output();
            #[cfg(not(windows))]
            let output = Command::new("sh").args(["-c", &full_cmd]).output();
            match output {
                Ok(res) => {
                    let mut raw = String::from_utf8_lossy(&res.stdout).to_string();
                    raw.push_str(&String::from_utf8_lossy(&res.stderr));
                    let code = res.status.code().unwrap_or(1);
                    println!("{}", condense_text(&raw, &full_cmd, code, 80));
                    ExitCode::from(u8::try_from(code.clamp(0, 255)).unwrap_or(1))
                }
                Err(e) => {
                    eprintln!("{e}");
                    ExitCode::from(1)
                }
            }
        }
        _ => ExitCode::from(2),
    }
}

#[cfg(test)]
mod tests {
    use super::condense_text;

    #[test]
    fn preserves_crlf_and_condenses_tests() {
        let raw = "spinner\rok_one\r\nPASS a.test.js\r\nPASS b.test.js\r\nFAIL c.test.js\r\nAssertionError: bad\r\n";
        let out = condense_text(raw, "npm test", 1, 80);
        assert!(out.contains("[2 passing lines omitted]"));
        assert!(out.contains("FAIL c.test.js"));
        assert!(out.contains("AssertionError: bad"));
        assert!(!out.contains("spinner"));
    }
}
