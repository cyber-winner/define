package main

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io"
	"os"
	"strings"
)

type Symbol struct {
	Kind      string `json:"kind"`
	Name      string `json:"name"`
	Signature string `json:"signature"`
	StartLine int    `json:"startLine"`
	EndLine   int    `json:"endLine"`
}

type ParseResult struct {
	TotalLines int      `json:"totalLines"`
	Symbols    []Symbol `json:"symbols"`
	Imports    []string `json:"imports"`
	Error      string   `json:"error,omitempty"`
}

func exprText(e ast.Expr) string {
	switch t := e.(type) {
	case *ast.Ident:
		return t.Name
	case *ast.StarExpr:
		return "*" + exprText(t.X)
	case *ast.SelectorExpr:
		return exprText(t.X) + "." + t.Sel.Name
	case *ast.ArrayType:
		return "[]" + exprText(t.Elt)
	default:
		return "_"
	}
}

func formatParams(fl *ast.FieldList) string {
	if fl == nil {
		return ""
	}
	var parts []string
	for _, f := range fl.List {
		if len(f.Names) == 0 {
			parts = append(parts, exprText(f.Type))
			continue
		}
		for _, n := range f.Names {
			parts = append(parts, n.Name)
		}
	}
	res := strings.Join(parts, ", ")
	if len(res) > 60 {
		return res[:57] + "..."
	}
	return res
}

func parseGoSource(filename string, src string, maxSymbols int) ParseResult {
	fset := token.NewFileSet()
	file, err := parser.ParseFile(fset, filename, src, parser.SkipObjectResolution)
	totalLines := strings.Count(src, "\n") + 1
	if err != nil {
		return ParseResult{TotalLines: totalLines, Error: err.Error()}
	}

	var imports []string
	for _, imp := range file.Imports {
		val := strings.Trim(imp.Path.Value, `"`)
		if val != "" {
			imports = append(imports, val)
		}
	}

	var symbols []Symbol
	for _, decl := range file.Decls {
		if len(symbols) >= maxSymbols {
			break
		}
		switch d := decl.(type) {
		case *ast.FuncDecl:
			start := fset.Position(d.Pos()).Line
			end := fset.Position(d.End()).Line
			recv := ""
			if d.Recv != nil && len(d.Recv.List) > 0 {
				recv = "(" + exprText(d.Recv.List[0].Type) + ") "
			}
			sig := fmt.Sprintf("%s%s(%s)", recv, d.Name.Name, formatParams(d.Type.Params))
			if len(sig) > 90 {
				sig = sig[:87] + "..."
			}
			symbols = append(symbols, Symbol{
				Kind:      "func",
				Name:      d.Name.Name,
				Signature: sig,
				StartLine: start,
				EndLine:   end,
			})
		case *ast.GenDecl:
			if d.Tok != token.TYPE {
				continue
			}
			for _, spec := range d.Specs {
				ts, ok := spec.(*ast.TypeSpec)
				if !ok {
					continue
				}
				kind := "type"
				switch ts.Type.(type) {
				case *ast.StructType:
					kind = "struct"
				case *ast.InterfaceType:
					kind = "interface"
				}
				symbols = append(symbols, Symbol{
					Kind:      kind,
					Name:      ts.Name.Name,
					Signature: ts.Name.Name,
					StartLine: fset.Position(ts.Pos()).Line,
					EndLine:   fset.Position(ts.End()).Line,
				})
				if len(symbols) >= maxSymbols {
					break
				}
			}
		}
	}

	return ParseResult{
		TotalLines: totalLines,
		Symbols:    symbols,
		Imports:    imports,
	}
}

func main() {
	if len(os.Args) >= 2 && os.Args[1] == "batch" {
		raw, err := io.ReadAll(os.Stdin)
		if err != nil {
			os.Exit(1)
		}
		var paths []string
		if err := json.Unmarshal(raw, &paths); err != nil {
			os.Exit(1)
		}
		out := make(map[string]ParseResult, len(paths))
		for _, p := range paths {
			b, err := os.ReadFile(p)
			if err != nil {
				continue
			}
			out[p] = parseGoSource(p, string(b), 60)
		}
		_ = json.NewEncoder(os.Stdout).Encode(out)
		return
	}

	maxSym := 80
	if len(os.Args) >= 3 {
		if n, err := fmt.Sscanf(os.Args[2], "%d", &maxSym); n != 1 || err != nil || maxSym <= 0 {
			maxSym = 80
		}
	}

	filename := "input.go"
	if len(os.Args) >= 2 && os.Args[1] != "-" {
		filename = os.Args[1]
		b, err := os.ReadFile(filename)
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		_ = json.NewEncoder(os.Stdout).Encode(parseGoSource(filename, string(b), maxSym))
		return
	}

	raw, err := io.ReadAll(os.Stdin)
	if err != nil {
		os.Exit(1)
	}
	_ = json.NewEncoder(os.Stdout).Encode(parseGoSource(filename, string(raw), maxSym))
}
