// The suite notification sender routes HTTP, SMTP and MQTT through one checked TCP gateway.
package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/nicholas-fedor/shoutrrr"
	"github.com/nicholas-fedor/shoutrrr/pkg/types"
)

type bufferedConn struct {
	net.Conn
	reader io.Reader
}

func (c *bufferedConn) Read(p []byte) (int, error) { return c.reader.Read(p) }

func gatewayDial(gateway, token string) func(context.Context, string, string) (net.Conn, error) {
	return func(ctx context.Context, network, address string) (net.Conn, error) {
		if network != "tcp" && network != "tcp4" && network != "tcp6" {
			return nil, errors.New("unsupported network")
		}
		connection, err := (&net.Dialer{Timeout: 10 * time.Second}).DialContext(ctx, "tcp", gateway)
		if err != nil {
			return nil, err
		}
		deadline := time.Now().Add(10 * time.Second)
		if value, ok := ctx.Deadline(); ok && value.Before(deadline) {
			deadline = value
		}
		connection.SetDeadline(deadline)
		request := &http.Request{Method: http.MethodConnect, URL: &url.URL{Opaque: address}, Host: address, Header: make(http.Header)}
		request.Header.Set("Proxy-Authorization", "Bearer "+token)
		if err = request.Write(connection); err != nil {
			connection.Close()
			return nil, err
		}
		reader := bufio.NewReader(connection)
		response, err := http.ReadResponse(reader, request)
		if err != nil {
			connection.Close()
			return nil, err
		}
		if response.StatusCode != http.StatusOK {
			response.Body.Close()
			connection.Close()
			return nil, errors.New("destination rejected by egress policy")
		}
		connection.SetDeadline(time.Time{})
		return &bufferedConn{connection, reader}, nil
	}
}

func run() error {
	args := os.Args[1:]
	if len(args) > 0 && args[0] == "send" {
		args = args[1:]
	}
	flags := flag.NewFlagSet("suite-shoutrrr", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	target := flags.String("url", "", "")
	message := flags.String("message", "", "")
	title := flags.String("title", "", "")
	if err := flags.Parse(args); err != nil {
		return errors.New("invalid arguments")
	}
	parsed, err := url.Parse(*target)
	if err != nil {
		return errors.New("invalid target")
	}
	allowed := ",telegram,discord,gotify,slack,matrix,ntfy,pushover,pushbullet,bark,smtp,googlechat,mattermost,rocketchat,teams,zulip,ifttt,join,opsgenie,generic,"
	scheme := strings.ToLower(strings.Split(parsed.Scheme, "+")[0])
	if scheme == "" || !strings.Contains(allowed, ","+scheme+",") {
		return errors.New("unsupported service")
	}
	gateway, token := os.Getenv("SUITE_NOTIFICATION_GATEWAY"), os.Getenv("SUITE_NOTIFICATION_GATEWAY_TOKEN")
	if gateway == "" && token == "" {
		for _, prefix := range []string{"HH_NOTIFICATION", "FINAPP_NOTIFICATION"} {
			gateway, token = os.Getenv(prefix+"_GATEWAY"), os.Getenv(prefix+"_GATEWAY_TOKEN")
			if gateway != "" || token != "" {
				break
			}
		}
	}
	if gateway == "" || token == "" {
		return errors.New("missing egress gateway")
	}
	dial := gatewayDial(gateway, token)
	transport := &http.Transport{DialContext: dial, TLSHandshakeTimeout: 10 * time.Second, ResponseHeaderTimeout: 15 * time.Second, IdleConnTimeout: 15 * time.Second}
	defer transport.CloseIdleConnections()
	client := &http.Client{Transport: transport, Timeout: 25 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
		return errors.New("notification redirects are disabled")
	}}
	sender, err := shoutrrr.NewSenderWithOptions(nil, types.SenderOptions{HTTPClient: client, DialContext: dial}, *target)
	if err != nil {
		return errors.New("invalid notification configuration")
	}
	params := types.Params{}
	if *title != "" {
		params["title"] = *title
	}
	for _, failure := range sender.Send(*message, &params) {
		if failure != nil {
			return errors.New("notification delivery failed")
		}
	}
	return nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err.Error())
		os.Exit(1)
	}
}
