use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Symbol {
    pub kind: String,
    pub name: String,
    pub signature: String,
    pub start_line: usize,
    pub end_line: usize,
}

#[derive(Debug, Default)]
pub struct AstResult {
    pub total_lines: usize,
    pub symbols: Vec<Symbol>,
    pub imports: Vec<String>,
}

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

pub fn result_to_json(res: &AstResult) -> String {
    let mut out = String::from("{\"totalLines\":");
    out.push_str(&res.total_lines.to_string());
    out.push_str(",\"symbols\":[");
    for (idx, s) in res.symbols.iter().enumerate() {
        if idx > 0 {
            out.push(',');
        }
        out.push_str("{\"kind\":");
        out.push_str(&json_escape(&s.kind));
        out.push_str(",\"name\":");
        out.push_str(&json_escape(&s.name));
        out.push_str(",\"signature\":");
        out.push_str(&json_escape(&s.signature));
        out.push_str(",\"startLine\":");
        out.push_str(&s.start_line.to_string());
        out.push_str(",\"endLine\":");
        out.push_str(&s.end_line.to_string());
        out.push('}');
    }
    out.push_str("],\"imports\":[");
    for (idx, imp) in res.imports.iter().enumerate() {
        if idx > 0 {
            out.push(',');
        }
        out.push_str(&json_escape(imp));
    }
    out.push_str("]}");
    out
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Lang {
    Rust,
    Js,
    Brace,
    Ruby,
}

fn detect_lang(path: &str) -> Lang {
    match Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "rs" => Lang::Rust,
        "js" | "jsx" | "mjs" | "cjs" | "ts" | "tsx" | "mts" | "cts" => Lang::Js,
        "rb" => Lang::Ruby,
        _ => Lang::Brace,
    }
}

/// Computes per-line brace depth changes and comments/strings mask using a real lexer.
fn compute_brace_spans(lines: &[&str], lang: Lang) -> Vec<(i32, bool)> {
    let mut out = Vec::with_capacity(lines.len());
    let mut in_block_comment = 0usize;
    let mut in_backtick = false;

    for line in lines {
        let bytes = line.as_bytes();
        let mut i = 0usize;
        let mut delta = 0i32;
        let mut has_open_brace = false;
        let mut in_single = false;
        let mut in_double = false;

        while i < bytes.len() {
            let b = bytes[i];
            let next = bytes.get(i + 1).copied().unwrap_or(0);

            if in_block_comment > 0 {
                if lang == Lang::Rust && b == b'/' && next == b'*' {
                    in_block_comment += 1;
                    i += 2;
                    continue;
                }
                if b == b'*' && next == b'/' {
                    in_block_comment -= 1;
                    i += 2;
                    continue;
                }
                i += 1;
                continue;
            }

            if in_single {
                if b == b'\\' {
                    i += 2;
                    continue;
                }
                if b == b'\'' {
                    in_single = false;
                }
                i += 1;
                continue;
            }

            if in_double {
                if b == b'\\' {
                    i += 2;
                    continue;
                }
                if b == b'"' {
                    in_double = false;
                }
                i += 1;
                continue;
            }

            if in_backtick {
                if b == b'\\' {
                    i += 2;
                    continue;
                }
                if b == b'`' {
                    in_backtick = false;
                }
                i += 1;
                continue;
            }

            if b == b'/' && next == b'/' {
                break;
            }
            if lang == Lang::Ruby && b == b'#' {
                break;
            }
            if b == b'/' && next == b'*' {
                in_block_comment += 1;
                i += 2;
                continue;
            }
            // Rust lifetimes ('a, 'static) are not char literals
            if b == b'\'' {
                if lang == Lang::Rust {
                    if next == b'\\' || bytes.get(i + 2).copied() == Some(b'\'') {
                        in_single = true;
                        i += 1;
                        continue;
                    }
                    i += 1;
                    continue;
                }
                in_single = true;
                i += 1;
                continue;
            }
            if b == b'"' {
                in_double = true;
                i += 1;
                continue;
            }
            if b == b'`' && lang == Lang::Js {
                in_backtick = true;
                i += 1;
                continue;
            }
            if b == b'{' {
                delta += 1;
                has_open_brace = true;
            } else if b == b'}' {
                delta -= 1;
            }
            i += 1;
        }
        out.push((delta, has_open_brace));
    }
    out
}

fn find_brace_end(spans: &[(i32, bool)], lines: &[&str], start_idx: usize) -> usize {
    let mut depth = 0i32;
    let mut opened = false;
    for idx in start_idx..lines.len() {
        let (delta, has_open) = spans[idx];
        if !opened && has_open {
            opened = true;
        }
        depth += delta;
        if opened && depth <= 0 {
            return idx + 1;
        }
        if !opened && idx > start_idx + 4 && lines[idx].trim_end().ends_with(';') {
            return idx + 1;
        }
    }
    (start_idx + 1).min(lines.len())
}

fn is_ident_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_' || b == b'$'
}

fn first_ident(s: &str) -> Option<&str> {
    let trimmed = s.trim_start();
    let bytes = trimmed.as_bytes();
    if bytes.is_empty() || !(bytes[0].is_ascii_alphabetic() || bytes[0] == b'_' || bytes[0] == b'$') {
        return None;
    }
    let mut end = 1;
    while end < bytes.len() && is_ident_char(bytes[end]) {
        end += 1;
    }
    Some(&trimmed[..end])
}

fn strip_leading_modifiers(mut t: &str) -> &str {
    loop {
        let before = t;
        for kw in [
            "export ", "default ", "pub(crate) ", "pub(super) ", "pub ",
            "async ", "unsafe ", "const ", "static ", "final ", "abstract ",
            "public ", "private ", "protected ", "internal ", "override ",
            "virtual ", "inline ", "extern ",
        ] {
            if let Some(rest) = t.strip_prefix(kw) {
                t = rest.trim_start();
            }
        }
        if t == before {
            break;
        }
    }
    t
}

fn match_symbol(line: &str, lang: Lang) -> Option<(String, String, String)> {
    let trimmed = line.trim();
    if trimmed.is_empty()
        || trimmed.starts_with("//")
        || trimmed.starts_with("/*")
        || trimmed.starts_with('*')
        || trimmed.starts_with('#')
    {
        return None;
    }

    if lang == Lang::Ruby {
        if let Some(rest) = trimmed.strip_prefix("class ").or_else(|| trimmed.strip_prefix("module ")) {
            let kind = if trimmed.starts_with("class ") { "class" } else { "module" };
            let name = first_ident(rest)?;
            return Some((kind.to_string(), name.to_string(), name.to_string()));
        }
        if let Some(rest) = trimmed.strip_prefix("def ") {
            let name = first_ident(rest)?;
            return Some(("def".to_string(), name.to_string(), name.to_string()));
        }
        return None;
    }

    let core = strip_leading_modifiers(trimmed);

    if lang == Lang::Rust {
        if let Some(rest) = core.strip_prefix("fn ") {
            let name = first_ident(rest)?;
            return Some(("fn".to_string(), name.to_string(), format!("{name}()")));
        }
        for kw in ["struct ", "enum ", "trait ", "mod "] {
            if let Some(rest) = core.strip_prefix(kw) {
                if kw == "mod " && trimmed.ends_with(';') {
                    return None;
                }
                let name = first_ident(rest)?;
                return Some((kw.trim().to_string(), name.to_string(), name.to_string()));
            }
        }
        if let Some(rest) = core.strip_prefix("impl") {
            if rest.starts_with([' ', '<']) && trimmed.contains('{') {
                let name = rest.split('{').next().unwrap_or("").trim();
                if !name.is_empty() {
                    return Some(("impl".to_string(), name.to_string(), name.to_string()));
                }
            }
        }
        return None;
    }

    if lang == Lang::Js {
        if let Some(rest) = core.strip_prefix("function* ").or_else(|| core.strip_prefix("function ")) {
            let name = first_ident(rest)?;
            let params = rest[name.len()..]
                .trim_start()
                .strip_prefix('(')
                .and_then(|p| p.split(')').next())
                .unwrap_or("")
                .trim();
            return Some(("fn".to_string(), name.to_string(), format!("{name}({params})")));
        }
        for kw in ["class ", "interface ", "type ", "enum "] {
            if let Some(rest) = core.strip_prefix(kw) {
                let name = first_ident(rest)?;
                return Some((kw.trim().to_string(), name.to_string(), name.to_string()));
            }
        }
        if let Some(rest) = trimmed
            .strip_prefix("export ")
            .map(str::trim_start)
            .and_then(|s| s.strip_prefix("const ").or_else(|| s.strip_prefix("let ")).or_else(|| s.strip_prefix("var ")))
        {
            let name = first_ident(rest)?;
            let kind = if trimmed.contains("=>") { "fn" } else { "const" };
            let sig = if kind == "fn" { format!("{name}=>()") } else { name.to_string() };
            return Some((kind.to_string(), name.to_string(), sig));
        }
        if let Some(rest) = core.strip_prefix("let ").or_else(|| core.strip_prefix("const ")) {
            if trimmed.contains("=>") {
                let name = first_ident(rest)?;
                return Some(("fn".to_string(), name.to_string(), format!("{name}=>()")));
            }
        }
        let indent = line.len() - line.trim_start().len();
        if (2..=6).contains(&indent) && trimmed.contains('{') {
            let clean = core.strip_prefix("async ").unwrap_or(core);
            if let Some(name) = first_ident(clean) {
                if !matches!(name, "if" | "for" | "while" | "switch" | "catch" | "constructor" | "return")
                    && clean[name.len()..].trim_start().starts_with('(')
                {
                    return Some(("method".to_string(), name.to_string(), format!("{name}()")));
                }
            }
        }
        return None;
    }

    // Generic brace languages (C/C++/Java/Kotlin/C#/PHP/Swift)
    for kw in ["class ", "interface ", "struct ", "enum ", "record ", "trait ", "protocol ", "namespace "] {
        if let Some(rest) = core.strip_prefix(kw) {
            let name = first_ident(rest)?;
            return Some((kw.trim().to_string(), name.to_string(), name.to_string()));
        }
    }
    if let Some(rest) = core.strip_prefix("fun ").or_else(|| core.strip_prefix("func ")).or_else(|| core.strip_prefix("function ")) {
        let name = first_ident(rest)?;
        return Some(("fn".to_string(), name.to_string(), format!("{name}()")));
    }
    if (trimmed.contains('{') || trimmed.ends_with(')')) && core.contains('(') {
        // C/C++/Java return-type + name(...)
        let before_paren = core.split('(').next().unwrap_or("").trim();
        if let Some(name) = before_paren.split_whitespace().last() {
            let clean_name = name.trim_start_matches('*').trim_start_matches('&');
            if !clean_name.is_empty()
                && !matches!(clean_name, "if" | "for" | "while" | "switch" | "catch" | "return" | "sizeof" | "else")
                && before_paren.split_whitespace().count() >= 2
                && first_ident(clean_name) == Some(clean_name)
            {
                return Some(("fn".to_string(), clean_name.to_string(), format!("{clean_name}()")));
            }
        }
    }

    None
}

fn extract_quoted(s: &str) -> Option<&str> {
    let q = if s.contains('\'') { '\'' } else if s.contains('"') { '"' } else { return None };
    let start = s.find(q)? + 1;
    let end = s[start..].find(q)? + start;
    Some(&s[start..end])
}

pub fn parse_source(file_path: &str, src: &str, max_symbols: usize) -> AstResult {
    let lang = detect_lang(file_path);
    let lines: Vec<&str> = src.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect();
    let spans = compute_brace_spans(&lines, lang);
    let mut symbols = Vec::new();
    let mut imports = BTreeSet::new();

    for (idx, line) in lines.iter().enumerate() {
        let t = line.trim();
        // Collect static imports
        match lang {
            Lang::Js => {
                if t.starts_with("import ") || t.starts_with("export ") {
                    if let Some(from_part) = t.split(" from ").nth(1) {
                        if let Some(spec) = extract_quoted(from_part) {
                            imports.insert(spec.to_string());
                        }
                    }
                }
                if let Some(req_pos) = t.find("require(") {
                    if let Some(spec) = extract_quoted(&t[req_pos..]) {
                        imports.insert(spec.to_string());
                    }
                }
            }
            Lang::Rust => {
                let core = strip_leading_modifiers(t);
                if let Some(rest) = core.strip_prefix("mod ") {
                    if let Some(name) = rest.strip_suffix(';').and_then(first_ident) {
                        imports.insert(format!("mod:{name}"));
                    }
                } else if let Some(rest) = core.strip_prefix("use ") {
                    if rest.starts_with("crate::") || rest.starts_with("super::") || rest.starts_with("self::") {
                        let clean = rest.trim_end_matches(';').split(['{', ' ']).next().unwrap_or("");
                        if !clean.is_empty() {
                            imports.insert(clean.trim_end_matches("::").to_string());
                        }
                    }
                }
            }
            Lang::Brace => {
                if let Some(rest) = t.strip_prefix("#include ") {
                    let rest_t = rest.trim();
                    if rest_t.starts_with('"') {
                        if let Some(spec) = extract_quoted(rest_t) {
                            imports.insert(format!("./{}", spec.trim_start_matches("./")));
                        }
                    }
                }
            }
            Lang::Ruby => {}
        }

        if symbols.len() >= max_symbols {
            continue;
        }
        if let Some((kind, name, sig)) = match_symbol(line, lang) {
            let mut start_line = idx + 1;
            // Attach preceding #[...] attributes (Rust) or @Annotation (Java/TS/Kotlin)
            while start_line > 1 {
                let prev = lines[start_line - 2].trim();
                if (lang == Lang::Rust && prev.starts_with("#["))
                    || ((lang == Lang::Brace || lang == Lang::Js) && prev.starts_with('@'))
                {
                    start_line -= 1;
                } else {
                    break;
                }
            }
            let end_line = if lang == Lang::Ruby {
                idx + 1
            } else {
                find_brace_end(&spans, &lines, idx)
            };
            let signature = if sig.len() > 90 {
                format!("{}...", &sig[..87])
            } else {
                sig
            };
            symbols.push(Symbol {
                kind,
                name,
                signature,
                start_line,
                end_line,
            });
        }
    }

    AstResult {
        total_lines: lines.len(),
        symbols,
        imports: imports.into_iter().collect(),
    }
}

pub fn parse_batch_paths(paths: &[String], max_symbols: usize) -> String {
    let mut out = String::from("{");
    let mut first = true;
    for p in paths {
        let Ok(src) = fs::read_to_string(p) else { continue };
        let res = parse_source(p, &src, max_symbols);
        if !first {
            out.push(',');
        }
        first = false;
        out.push_str(&json_escape(p));
        out.push(':');
        out.push_str(&result_to_json(&res));
    }
    out.push('}');
    out
}

pub fn parse_json_string_array(raw: &str) -> Vec<String> {
    let mut items = Vec::new();
    let bytes = raw.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'"' {
            i += 1;
            let mut s = String::new();
            while i < bytes.len() {
                if bytes[i] == b'\\' && i + 1 < bytes.len() {
                    let next = bytes[i + 1];
                    match next {
                        b'"' => s.push('"'),
                        b'\\' => s.push('\\'),
                        b'n' => s.push('\n'),
                        b'r' => s.push('\r'),
                        b't' => s.push('\t'),
                        _ => s.push(next as char),
                    }
                    i += 2;
                    continue;
                }
                if bytes[i] == b'"' {
                    i += 1;
                    break;
                }
                let ch = raw[i..].chars().next().unwrap();
                s.push(ch);
                i += ch.len_utf8();
            }
            items.push(s);
        } else {
            i += 1;
        }
    }
    items
}

#[cfg(test)]
mod tests {
    use super::parse_source;

    #[test]
    fn parses_rust_attributes_braces_in_strings_and_imports() {
        let src = r#"
mod util;
use crate::core::auth;

#[derive(Debug)]
pub struct Config {
    pub brace_str: &'static str,
}

#[inline]
pub async fn run_task(
    x: i32,
) -> i32 {
    let s = "} fake close brace in string";
    x + 1
}
"#;
        let res = parse_source("src/lib.rs", src.trim(), 80);
        assert!(res.imports.contains(&"mod:util".to_string()));
        assert!(res.imports.contains(&"crate::core::auth".to_string()));
        assert_eq!(res.symbols.len(), 2);
        assert_eq!(res.symbols[0].name, "Config");
        assert_eq!(res.symbols[0].start_line, 4);
        assert_eq!(res.symbols[0].end_line, 7);
        assert_eq!(res.symbols[1].name, "run_task");
        assert_eq!(res.symbols[1].start_line, 9);
        assert_eq!(res.symbols[1].end_line, 15);
    }

    #[test]
    fn parses_c_headers_and_functions() {
        let src = r#"
#include "parser.h"
#include <stdio.h>

struct Token {
    int kind;
};

int eval_node(int a, int b) {
    return a + b;
}
"#;
        let res = parse_source("engine.c", src.trim(), 80);
        assert_eq!(res.imports, vec!["./parser.h"]);
        assert_eq!(res.symbols[0].name, "Token");
        assert_eq!(res.symbols[1].name, "eval_node");
    }
}
