#!/usr/bin/env python3
"""Stdlib Python AST extractor for DEFINE (single file or batch mode)."""

import ast
import json
import sys


def parse_source(src: str, max_symbols: int = 80) -> dict:
    lines = src.splitlines()
    try:
        tree = ast.parse(src)
    except SyntaxError as exc:
        return {"totalLines": len(lines), "symbols": [], "imports": [], "error": str(exc)}

    symbols = []
    imports = []

    def visit(nodes):
        for node in nodes:
            if len(symbols) >= max_symbols:
                return
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                kind = "class" if isinstance(node, ast.ClassDef) else "def"
                decs = [getattr(d, "lineno", node.lineno) for d in getattr(node, "decorator_list", [])]
                start = min([node.lineno] + decs)
                end = getattr(node, "end_lineno", node.lineno)
                if kind == "class":
                    sig = node.name
                else:
                    args = [a.arg for a in node.args.args]
                    sig = f"{node.name}({', '.join(args)})"
                symbols.append({
                    "kind": kind,
                    "name": node.name,
                    "signature": sig[:90],
                    "startLine": start,
                    "endLine": end,
                })
                if isinstance(node, ast.ClassDef):
                    visit(node.body)

    visit(tree.body)

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if alias.name and alias.name not in imports:
                    imports.append(alias.name)
        elif isinstance(node, ast.ImportFrom):
            dots = "." * (node.level or 0)
            mod = node.module or ""
            spec = f"{dots}{mod}"
            if spec and spec not in imports:
                imports.append(spec)

    return {
        "totalLines": len(lines),
        "symbols": symbols[:max_symbols],
        "imports": imports,
    }


def main():
    args = sys.argv[1:]
    if args and args[0] == "batch":
        paths = json.loads(sys.stdin.read() or "[]")
        out = {}
        for path in paths:
            try:
                with open(path, "r", encoding="utf-8") as fh:
                    out[path] = parse_source(fh.read(), 60)
            except OSError:
                continue
        sys.stdout.write(json.dumps(out))
        return

    max_sym = int(args[1]) if len(args) > 1 else 80
    if args and args[0] != "-":
        with open(args[0], "r", encoding="utf-8") as fh:
            src = fh.read()
    else:
        src = sys.stdin.read()
    sys.stdout.write(json.dumps(parse_source(src, max_sym)))


if __name__ == "__main__":
    main()
