package api

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"strconv"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/smithy-go"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
)

// maxUpload is S3's limit for a single PUT.
const maxUpload = 5 << 30

// Bucket is one S3 bucket.
type Bucket struct {
	Name    string    `json:"name"`
	Created time.Time `json:"created"`
}

// Object is one S3 object.
type Object struct {
	Key      string    `json:"key"`
	Size     int64     `json:"size"`
	Modified time.Time `json:"modified"`
}

// ObjectPage is one page of a bucket listing under a prefix, split at "/".
type ObjectPage struct {
	// Prefixes are the "folders" directly under the prefix, each ending in "/".
	Prefixes []string `json:"prefixes"`
	Objects  []Object `json:"objects"`
	// NextToken fetches the next page; empty on the last one.
	NextToken string `json:"nextToken,omitempty"`
}

// ObjectBody is an object's content, for download. The caller closes Body.
type ObjectBody struct {
	Body        io.ReadCloser
	Size        int64
	ContentType string
}

// S3 is what the /api/s3 routes need from S3.
type S3 interface {
	ListBuckets(ctx context.Context) ([]Bucket, error)
	CreateBucket(ctx context.Context, name string) error
	DeleteBucket(ctx context.Context, name string) error
	ListObjects(ctx context.Context, bucket, prefix, token string) (ObjectPage, error)
	PutObject(ctx context.Context, bucket, key string, body io.Reader, size int64, contentType string) error
	GetObject(ctx context.Context, bucket, key string) (ObjectBody, error)
	DeleteObject(ctx context.Context, bucket, key string) error
}

func routeS3(mux *http.ServeMux, s S3) {
	mux.HandleFunc("GET /api/s3/buckets", func(w http.ResponseWriter, r *http.Request) {
		buckets, err := s.ListBuckets(r.Context())
		if err != nil {
			writeAWSError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, buckets)
	})

	mux.HandleFunc("POST /api/s3/buckets", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Name string `json:"name"`
		}
		if err := readJSON(w, r, &body); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		if body.Name == "" {
			writeError(w, http.StatusBadRequest, "bucket name is required")
			return
		}
		if err := s.CreateBucket(r.Context(), body.Name); err != nil {
			writeAWSError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, Bucket{Name: body.Name, Created: time.Now().UTC()})
	})

	mux.HandleFunc("DELETE /api/s3/buckets/{bucket}", func(w http.ResponseWriter, r *http.Request) {
		if err := s.DeleteBucket(r.Context(), r.PathValue("bucket")); err != nil {
			writeAWSError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("GET /api/s3/buckets/{bucket}/objects", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		page, err := s.ListObjects(r.Context(), r.PathValue("bucket"), q.Get("prefix"), q.Get("token"))
		if err != nil {
			writeAWSError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, page)
	})

	// Single objects take their key from ?key=, since keys contain "/".
	mux.HandleFunc("PUT /api/s3/buckets/{bucket}/object", func(w http.ResponseWriter, r *http.Request) {
		key, ok := objectKey(w, r)
		if !ok {
			return
		}
		if r.ContentLength < 0 {
			writeError(w, http.StatusLengthRequired, "upload needs a Content-Length")
			return
		}
		if r.ContentLength > maxUpload {
			writeError(w, http.StatusRequestEntityTooLarge, "upload is larger than S3's 5 GiB single-PUT limit")
			return
		}
		ct := r.Header.Get("Content-Type")
		if ct == "" {
			ct = "application/octet-stream"
		}
		body := http.MaxBytesReader(w, r.Body, r.ContentLength)
		if err := s.PutObject(r.Context(), r.PathValue("bucket"), key, body, r.ContentLength, ct); err != nil {
			writeAWSError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("GET /api/s3/buckets/{bucket}/object", func(w http.ResponseWriter, r *http.Request) {
		key, ok := objectKey(w, r)
		if !ok {
			return
		}
		obj, err := s.GetObject(r.Context(), r.PathValue("bucket"), key)
		if err != nil {
			writeAWSError(w, err)
			return
		}
		defer func() { _ = obj.Body.Close() }() // read-only body; a close error changes nothing
		h := w.Header()
		// Always a download: the content comes from the emulator, and must never
		// render or run on this origin.
		h.Set("Content-Type", obj.ContentType)
		h.Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": path.Base(key)}))
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "sandbox")
		if obj.Size >= 0 {
			h.Set("Content-Length", strconv.FormatInt(obj.Size, 10))
		}
		_, _ = io.Copy(w, obj.Body) // the client went away; nothing to do
	})

	mux.HandleFunc("DELETE /api/s3/buckets/{bucket}/object", func(w http.ResponseWriter, r *http.Request) {
		key, ok := objectKey(w, r)
		if !ok {
			return
		}
		if err := s.DeleteObject(r.Context(), r.PathValue("bucket"), key); err != nil {
			writeAWSError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
}

func objectKey(w http.ResponseWriter, r *http.Request) (string, bool) {
	key := r.URL.Query().Get("key")
	if key == "" {
		writeError(w, http.StatusBadRequest, "object key is required (?key=)")
		return "", false
	}
	return key, true
}

// writeAWSError maps an S3 or connection error to an HTTP response.
func writeAWSError(w http.ResponseWriter, err error) {
	if errors.Is(err, awsemulator.ErrNotRunning) {
		writeError(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	var apiErr smithy.APIError
	if !errors.As(err, &apiErr) {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	code := http.StatusBadGateway
	switch apiErr.ErrorCode() {
	case "NoSuchBucket", "NoSuchKey", "NotFound":
		code = http.StatusNotFound
	case "BucketAlreadyExists", "BucketAlreadyOwnedByYou", "BucketNotEmpty":
		code = http.StatusConflict
	case "InvalidBucketName", "InvalidArgument", "KeyTooLongError":
		code = http.StatusBadRequest
	case "EntityTooLarge", "RequestEntityTooLarge":
		// AWS Emulator caps a single PUT well below S3's 5 GiB.
		code = http.StatusRequestEntityTooLarge
	}
	msg := apiErr.ErrorMessage()
	if msg == "" {
		msg = apiErr.ErrorCode()
	}
	writeJSON(w, code, Error{Error: msg, Code: apiErr.ErrorCode()})
}

// emulatorS3 is S3 backed by the emulator.
type emulatorS3 struct {
	src *awsemulator.Source
}

// NewEmulatorS3 returns an S3 that sends requests to the emulator src points at.
func NewEmulatorS3(src *awsemulator.Source) S3 {
	return emulatorS3{src: src}
}

func (e emulatorS3) client(ctx context.Context) (*s3.Client, error) {
	conn, err := e.src.Conn(ctx)
	if err != nil {
		return nil, err
	}
	// Path-style: the endpoint is an IP, so bucket subdomains can't resolve.
	return s3.NewFromConfig(conn.AWS, func(o *s3.Options) { o.UsePathStyle = true }), nil
}

func (e emulatorS3) ListBuckets(ctx context.Context) ([]Bucket, error) {
	c, err := e.client(ctx)
	if err != nil {
		return nil, err
	}
	buckets := []Bucket{}
	p := s3.NewListBucketsPaginator(c, &s3.ListBucketsInput{})
	for p.HasMorePages() {
		out, err := p.NextPage(ctx)
		if err != nil {
			return nil, fmt.Errorf("list buckets: %w", err)
		}
		for _, b := range out.Buckets {
			buckets = append(buckets, Bucket{Name: aws.ToString(b.Name), Created: aws.ToTime(b.CreationDate)})
		}
	}
	return buckets, nil
}

func (e emulatorS3) CreateBucket(ctx context.Context, name string) error {
	c, err := e.client(ctx)
	if err != nil {
		return err
	}
	if _, err := c.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: aws.String(name)}); err != nil {
		return fmt.Errorf("create bucket %s: %w", name, err)
	}
	return nil
}

func (e emulatorS3) DeleteBucket(ctx context.Context, name string) error {
	c, err := e.client(ctx)
	if err != nil {
		return err
	}
	if _, err := c.DeleteBucket(ctx, &s3.DeleteBucketInput{Bucket: aws.String(name)}); err != nil {
		return fmt.Errorf("delete bucket %s: %w", name, err)
	}
	return nil
}

func (e emulatorS3) ListObjects(ctx context.Context, bucket, prefix, token string) (ObjectPage, error) {
	c, err := e.client(ctx)
	if err != nil {
		return ObjectPage{}, err
	}
	in := &s3.ListObjectsV2Input{
		Bucket:    aws.String(bucket),
		Delimiter: aws.String("/"),
		MaxKeys:   aws.Int32(500),
	}
	if prefix != "" {
		in.Prefix = aws.String(prefix)
	}
	if token != "" {
		in.ContinuationToken = aws.String(token)
	}
	out, err := c.ListObjectsV2(ctx, in)
	if err != nil {
		return ObjectPage{}, fmt.Errorf("list objects in %s: %w", bucket, err)
	}
	page := ObjectPage{Prefixes: []string{}, Objects: []Object{}}
	for _, p := range out.CommonPrefixes {
		page.Prefixes = append(page.Prefixes, aws.ToString(p.Prefix))
	}
	for _, o := range out.Contents {
		page.Objects = append(page.Objects, Object{
			Key:      aws.ToString(o.Key),
			Size:     aws.ToInt64(o.Size),
			Modified: aws.ToTime(o.LastModified),
		})
	}
	if aws.ToBool(out.IsTruncated) {
		page.NextToken = aws.ToString(out.NextContinuationToken)
	}
	return page, nil
}

func (e emulatorS3) PutObject(ctx context.Context, bucket, key string, body io.Reader, size int64, contentType string) error {
	c, err := e.client(ctx)
	if err != nil {
		return err
	}
	_, err = c.PutObject(ctx, &s3.PutObjectInput{
		Bucket:        aws.String(bucket),
		Key:           aws.String(key),
		Body:          body,
		ContentLength: aws.Int64(size),
		ContentType:   aws.String(contentType),
	}, func(o *s3.Options) {
		// body streams from the browser and can't be rewound, so a retry
		// could only fail with a less useful error than the first attempt's.
		o.RetryMaxAttempts = 1
	})
	if err != nil {
		return fmt.Errorf("put s3://%s/%s: %w", bucket, key, err)
	}
	return nil
}

func (e emulatorS3) GetObject(ctx context.Context, bucket, key string) (ObjectBody, error) {
	c, err := e.client(ctx)
	if err != nil {
		return ObjectBody{}, err
	}
	out, err := c.GetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(bucket), Key: aws.String(key)})
	if err != nil {
		return ObjectBody{}, fmt.Errorf("get s3://%s/%s: %w", bucket, key, err)
	}
	ct := aws.ToString(out.ContentType)
	if ct == "" {
		ct = "application/octet-stream"
	}
	size := int64(-1)
	if out.ContentLength != nil {
		size = *out.ContentLength
	}
	return ObjectBody{Body: out.Body, Size: size, ContentType: ct}, nil
}

func (e emulatorS3) DeleteObject(ctx context.Context, bucket, key string) error {
	c, err := e.client(ctx)
	if err != nil {
		return err
	}
	if _, err := c.DeleteObject(ctx, &s3.DeleteObjectInput{Bucket: aws.String(bucket), Key: aws.String(key)}); err != nil {
		return fmt.Errorf("delete s3://%s/%s: %w", bucket, key, err)
	}
	return nil
}
