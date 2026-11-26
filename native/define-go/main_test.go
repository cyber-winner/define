package main

import "testing"

func TestParseGoSource(t *testing.T) {
	src := `package demo

import (
	"fmt"
	"./internal/auth"
)

type Server struct {
	Port int
}

func (s *Server) Start(port int) error {
	fmt.Println(port)
	return nil
}

func Helper() {}
`
	res := parseGoSource("server.go", src, 80)
	if res.Error != "" {
		t.Fatalf("unexpected error: %s", res.Error)
	}
	if len(res.Imports) != 2 || res.Imports[1] != "./internal/auth" {
		t.Fatalf("unexpected imports: %#v", res.Imports)
	}
	if len(res.Symbols) != 3 {
		t.Fatalf("expected 3 symbols, got %d", len(res.Symbols))
	}
	if res.Symbols[0].Kind != "struct" || res.Symbols[0].Name != "Server" {
		t.Fatalf("unexpected first symbol: %#v", res.Symbols[0])
	}
	if res.Symbols[1].Signature != "(*Server) Start(port)" {
		t.Fatalf("unexpected method signature: %s", res.Symbols[1].Signature)
	}
}
