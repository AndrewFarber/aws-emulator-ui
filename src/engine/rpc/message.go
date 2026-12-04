// Package rpc is JSON-RPC 2.0 over a pair of byte streams, one JSON object per
// line. The engine serves it on stdin and stdout for the desktop app.
//
// A Router holds the methods; a Conn serves one Router to one client. Besides
// the registered methods, every Conn answers "subscribe" and "unsubscribe"
// (see Topic) and honors the "$/cancelRequest" notification.
package rpc

import "encoding/json"

// version is the JSON-RPC version every message carries.
const version = "2.0"

// MaxMessageSize is the largest message a Conn accepts, in bytes. Larger
// messages are refused without ending the connection.
const MaxMessageSize = 1 << 20

// JSON-RPC 2.0 error codes.
const (
	codeParseError     = -32700
	codeInvalidRequest = -32600
	codeMethodNotFound = -32601
	codeInvalidParams  = -32602
	codeInternalError  = -32603
	// codeServerError is for failures with an ErrorKind other than Invalid.
	codeServerError = -32000
)

// nullID answers a message whose ID couldn't be read.
var nullID = json.RawMessage("null")

// incoming is any message from the client: a request, which has an ID and
// gets a response, or a notification, which has no ID and gets none.
type incoming struct {
	Version string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

func (m incoming) isNotification() bool {
	return m.ID == nil
}

// response answers one request. Exactly one of Result and Error is set.
type response struct {
	Version string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *errorObject    `json:"error,omitempty"`
}

// notification is a message from the engine that expects no answer.
type notification struct {
	Version string `json:"jsonrpc"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

// errorObject is JSON-RPC's error member.
type errorObject struct {
	Code    int        `json:"code"`
	Message string     `json:"message"`
	Data    *ErrorData `json:"data,omitempty"`
}

// ErrorData is the data member of an error with a kind: the ontology's error
// kind, and the instance's own error code when it returned one.
type ErrorData struct {
	Kind ErrorKind `json:"kind"`
	Code string    `json:"code,omitempty"`
}

// cancelParams are the params of the "$/cancelRequest" notification.
type cancelParams struct {
	ID json.RawMessage `json:"id"`
}
