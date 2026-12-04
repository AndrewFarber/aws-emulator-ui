package aws

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"

	awssdk "github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"

	awscloud "github.com/AndrewFarber/slipwork/src/engine/clouds/aws"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
	"github.com/AndrewFarber/slipwork/src/engine/invoke"
)

// maxUpload is S3's limit for a single PUT: 5 GiB.
const maxUpload = 5 << 30

// Transfer names one S3 object and a local file.
type Transfer struct {
	Bucket string
	Key    string
	// Path is the local file. The desktop app's main process sets it from a
	// file the person chose; the renderer never names one.
	Path string
	// ContentType is the object's media type on upload; empty lets S3 choose.
	ContentType string
}

// Upload sends the local file to S3 as one object.
func Upload(ctx context.Context, conn instance.Conn, t Transfer) error {
	client, err := s3Client(conn)
	if err != nil {
		return err
	}

	file, err := os.Open(t.Path)
	if err != nil {
		return fmt.Errorf("open %s: %w", t.Path, err)
	}
	defer func() { _ = file.Close() }() // read-only; a close error changes nothing

	info, err := file.Stat()
	if err != nil {
		return fmt.Errorf("read %s: %w", t.Path, err)
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("%s is not a regular file: %w", t.Path, invoke.ErrInvalidInput)
	}
	if info.Size() > maxUpload {
		return fmt.Errorf("%s is %d bytes, over S3's 5 GiB limit for one upload: %w", t.Path, info.Size(), invoke.ErrInvalidInput)
	}

	input := &s3.PutObjectInput{
		Bucket:        awssdk.String(t.Bucket),
		Key:           awssdk.String(t.Key),
		Body:          file,
		ContentLength: awssdk.Int64(info.Size()),
	}
	if t.ContentType != "" {
		input.ContentType = awssdk.String(t.ContentType)
	}
	if _, err := client.PutObject(ctx, input); err != nil {
		return instanceError(err)
	}
	return nil
}

// Download saves one S3 object to the local file and returns its size. It
// writes a temporary file next to the target and renames it when complete,
// so a failed download never leaves a partial file at the target.
func Download(ctx context.Context, conn instance.Conn, t Transfer) (int64, error) {
	client, err := s3Client(conn)
	if err != nil {
		return 0, err
	}

	output, err := client.GetObject(ctx, &s3.GetObjectInput{
		Bucket: awssdk.String(t.Bucket),
		Key:    awssdk.String(t.Key),
	})
	if err != nil {
		return 0, instanceError(err)
	}
	defer func() { _ = output.Body.Close() }() // read-only; a close error changes nothing

	temporary, err := os.CreateTemp(filepath.Dir(t.Path), ".slipwork-download-*")
	if err != nil {
		return 0, fmt.Errorf("create a file next to %s: %w", t.Path, err)
	}
	size, err := writeAndClose(temporary, output.Body)
	if err != nil {
		_ = os.Remove(temporary.Name()) // best effort; the error below matters more
		return 0, fmt.Errorf("save %s: %w", t.Path, err)
	}
	if err := os.Rename(temporary.Name(), t.Path); err != nil {
		_ = os.Remove(temporary.Name()) // best effort; the error below matters more
		return 0, fmt.Errorf("save %s: %w", t.Path, err)
	}
	return size, nil
}

// writeAndClose copies body into file and closes it, returning the bytes
// written. Both the copy and the close must succeed.
func writeAndClose(file *os.File, body io.Reader) (int64, error) {
	size, copyErr := io.Copy(file, body)
	closeErr := file.Close()
	return size, errors.Join(copyErr, closeErr)
}

// s3Client builds an S3 client for an AWS connection.
func s3Client(conn instance.Conn) (*s3.Client, error) {
	awsConn, ok := conn.(awscloud.Conn)
	if !ok {
		return nil, fmt.Errorf("connection speaks %q: %w", conn.Cloud(), invoke.ErrNoInvoker)
	}
	return newS3Client(awsConn.Config), nil
}
