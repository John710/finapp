// Tests prove both HTTP and SMTP use the checked gateway and preserve buffered protocol bytes.
package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestGatewayKeepsBufferedGreeting(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "CONNECT" || r.Header.Get("Proxy-Authorization") != "Bearer test-token" {
			t.Error("missing gateway authorization")
		}
		connection, buffer, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer connection.Close()
		buffer.WriteString("HTTP/1.1 200 Connection Established\r\n\r\n220 greeting\r\n")
		buffer.Flush()
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	connection, err := gatewayDial(strings.TrimPrefix(server.URL, "http://"), "test-token")(ctx, "tcp", "mail.example.com:25")
	if err != nil {
		t.Fatal(err)
	}
	defer connection.Close()
	greeting, err := io.ReadAll(connection)
	if err != nil {
		t.Fatal(err)
	}
	if string(greeting) != "220 greeting\r\n" {
		t.Fatalf("lost buffered bytes: %q", greeting)
	}
}

func TestServicesCannotBypassGateway(t *testing.T) {
	for _, target := range []string{"generic://127.0.0.1:9/audit", "smtp://user:password@127.0.0.1:9/?from=from@example.com&to=to@example.com&encryption=None"} {
		for _, prefix := range []string{"SUITE_NOTIFICATION", "HH_NOTIFICATION", "FINAPP_NOTIFICATION"} {
			t.Run(prefix+"/"+strings.Split(target, ":")[0], func(t *testing.T) {
				requests := make(chan string, 8)
				server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { requests <- r.Host; w.WriteHeader(http.StatusForbidden) }))
				defer server.Close()
				t.Setenv(prefix+"_GATEWAY", strings.TrimPrefix(server.URL, "http://"))
				t.Setenv(prefix+"_GATEWAY_TOKEN", "test-token")
				original := os.Args
				defer func() { os.Args = original }()
				os.Args = []string{"sender", "send", "--url", target, "--message", "test"}
				if run() == nil {
					t.Fatal("a rejected destination was accepted")
				}
				select {
				case destination := <-requests:
					if destination != "127.0.0.1:9" {
						t.Fatalf("unexpected destination %q", destination)
					}
				default:
					t.Fatal("service bypassed the checked gateway")
				}
			})
		}
	}
}
