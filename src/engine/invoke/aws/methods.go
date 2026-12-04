package aws

import (
	"context"
	"path/filepath"

	"github.com/AndrewFarber/slipwork/src/engine"
	"github.com/AndrewFarber/slipwork/src/engine/rpc"
)

// UploadParams are s3.upload's params.
type UploadParams struct {
	Instance    string `json:"instance"`
	Bucket      string `json:"bucket"`
	Key         string `json:"key"`
	Path        string `json:"path"`
	ContentType string `json:"contentType,omitempty"`
}

// DownloadParams are s3.download's params.
type DownloadParams struct {
	Instance string `json:"instance"`
	Bucket   string `json:"bucket"`
	Key      string `json:"key"`
	Path     string `json:"path"`
}

// DownloadResult is the size of the saved file, in bytes.
type DownloadResult struct {
	Size int64 `json:"size"`
}

// RegisterTransfers adds s3.upload and s3.download to router. Both take a
// local file path, so only the desktop app's main process may call them
// (MainOnly); it sets the path from a file the person chose.
func RegisterTransfers(router *rpc.Router, e *engine.Engine) {
	rpc.Handle(router, rpc.Method{Name: "s3.upload", MainOnly: true}, func(ctx context.Context, p UploadParams) (struct{}, error) {
		if err := requireAbsolute(p.Path); err != nil {
			return struct{}{}, err
		}
		found, err := e.FindInstance(p.Instance)
		if err != nil {
			return struct{}{}, err
		}
		conn, err := found.Conn(ctx)
		if err != nil {
			return struct{}{}, engine.ToRPCError(err)
		}
		transfer := Transfer{Bucket: p.Bucket, Key: p.Key, Path: p.Path, ContentType: p.ContentType}
		return struct{}{}, engine.ToRPCError(Upload(ctx, conn, transfer))
	})

	rpc.Handle(router, rpc.Method{Name: "s3.download", MainOnly: true}, func(ctx context.Context, p DownloadParams) (DownloadResult, error) {
		if err := requireAbsolute(p.Path); err != nil {
			return DownloadResult{}, err
		}
		found, err := e.FindInstance(p.Instance)
		if err != nil {
			return DownloadResult{}, err
		}
		conn, err := found.Conn(ctx)
		if err != nil {
			return DownloadResult{}, engine.ToRPCError(err)
		}
		transfer := Transfer{Bucket: p.Bucket, Key: p.Key, Path: p.Path}
		size, err := Download(ctx, conn, transfer)
		return DownloadResult{Size: size}, engine.ToRPCError(err)
	})
}

// requireAbsolute refuses a relative path: the engine's working folder is no
// business of the client's.
func requireAbsolute(path string) error {
	if !filepath.IsAbs(path) {
		return rpc.NewError(rpc.Invalid, "params: path %q is not absolute", path)
	}
	return nil
}
