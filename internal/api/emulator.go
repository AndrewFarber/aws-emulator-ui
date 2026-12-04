package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/AndrewFarber/slipwork/src/engine/drivers/awsemulator"
	"github.com/AndrewFarber/slipwork/src/engine/instance"
)

// Status is the response of GET /api/status.
type Status struct {
	Emulator EmulatorStatus `json:"emulator"`
}

// EmulatorStatus says whether the emulator answers, where it is, and whether
// slipwork runs it.
type EmulatorStatus struct {
	Port     int    `json:"port"`
	RunDir   string `json:"runDir"`
	Endpoint string `json:"endpoint,omitempty"`
	Region   string `json:"region,omitempty"`
	Healthy  bool   `json:"healthy"`
	Error    string `json:"error,omitempty"`
	// CanStart is true when slipwork ui can start and stop an emulator itself.
	CanStart bool `json:"canStart"`
	// Managed is the emulator slipwork ui started; its state is "stopped" when it
	// runs none. A healthy emulator that isn't managed was started elsewhere.
	Managed instance.ProcessStatus `json:"managed"`
}

func routeEmulator(mux *http.ServeMux, src *awsemulator.Source, port int, proc *awsemulator.Process) {
	mux.HandleFunc("GET /api/status", func(w http.ResponseWriter, r *http.Request) {
		st := EmulatorStatus{Port: port, RunDir: src.Dir(), Managed: instance.ProcessStatus{State: instance.Stopped}}
		if proc != nil {
			st.CanStart = proc.CanStart()
			st.Managed = proc.Status()
		}
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		conn, err := src.Conn(ctx)
		if err == nil {
			st.Endpoint, st.Region = conn.Endpoint, conn.Region
			err = conn.Healthy(ctx)
		}
		if err != nil {
			st.Error = err.Error()
		} else {
			st.Healthy = true
		}
		writeJSON(w, http.StatusOK, Status{Emulator: st})
	})

	mux.HandleFunc("POST /api/emulator/start", func(w http.ResponseWriter, _ *http.Request) {
		if proc == nil {
			writeError(w, http.StatusNotImplemented, "this slipwork ui can't start an emulator")
			return
		}
		if err := proc.Start(); err != nil {
			writeProcessError(w, err)
			return
		}
		writeJSON(w, http.StatusAccepted, proc.Status())
	})

	mux.HandleFunc("POST /api/emulator/stop", func(w http.ResponseWriter, r *http.Request) {
		if proc == nil {
			writeError(w, http.StatusNotImplemented, "this slipwork ui can't stop an emulator")
			return
		}
		// Not r.Context(): a client that goes away mid-stop (a closed tab) must
		// not turn the graceful stop into a SIGKILL.
		if err := proc.Stop(context.WithoutCancel(r.Context())); err != nil {
			writeProcessError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, proc.Status())
	})

	// Server-sent events: every kept line, then new ones as they arrive. Event
	// IDs are "<epoch>-<seq>". A reconnecting EventSource sends Last-Event-ID;
	// from this buffer it resumes after it. Otherwise (a first connection, or
	// one from before slipwork ui restarted, whose seq means nothing here) the
	// stream starts with a "reset" event, telling the client to drop what it
	// shows, and sends every kept line.
	mux.HandleFunc("GET /api/emulator/logs", func(w http.ResponseWriter, r *http.Request) {
		if proc == nil {
			writeError(w, http.StatusNotImplemented, "this slipwork ui doesn't run an emulator")
			return
		}
		flusher, ok := w.(http.Flusher)
		if !ok {
			writeError(w, http.StatusInternalServerError, "streaming unsupported")
			return
		}
		logs := proc.Logs()
		epoch := logs.Epoch()
		seq, resumed := resumeAfter(r.Header.Get("Last-Event-ID"), epoch)
		h := w.Header()
		h.Set("Content-Type", "text/event-stream")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Accel-Buffering", "no")
		w.WriteHeader(http.StatusOK)
		if !resumed {
			// Sets the client's last event ID to this epoch, so even a
			// reconnect before any line arrives resumes from the start.
			// (Data must be non-empty, or browsers don't dispatch the event.)
			fmt.Fprintf(w, "event: reset\nid: %s--1\ndata: reset\n\n", epoch)
		}
		flusher.Flush()

		keepAlive := time.NewTicker(15 * time.Second)
		defer keepAlive.Stop()
		for {
			lines, wake := logs.Since(seq)
			for _, l := range lines {
				data, _ := json.Marshal(l) // a struct of a string and an int can't fail
				fmt.Fprintf(w, "id: %s-%d\ndata: %s\n\n", epoch, l.Seq, data)
				seq = l.Seq
			}
			flusher.Flush()
			select {
			case <-r.Context().Done():
				return
			case <-wake:
			case <-keepAlive.C:
				fmt.Fprint(w, ": keep-alive\n\n")
			}
		}
	})
}

// resumeAfter parses a Last-Event-ID of "<epoch>-<seq>". It returns the seq to
// resume after, and whether it belongs to the current epoch; if not, -1 (send
// everything) and false.
func resumeAfter(lastEventID, epoch string) (int64, bool) {
	e, s, ok := strings.Cut(lastEventID, "-")
	if !ok || e != epoch {
		return -1, false
	}
	seq, err := strconv.ParseInt(s, 10, 64)
	if err != nil || seq < -1 {
		return -1, false
	}
	return seq, true
}

func writeProcessError(w http.ResponseWriter, err error) {
	code := http.StatusInternalServerError
	switch {
	case errors.Is(err, instance.ErrNoBinary):
		code = http.StatusNotImplemented
	case errors.Is(err, instance.ErrPortInUse),
		errors.Is(err, instance.ErrAlreadyRunning),
		errors.Is(err, instance.ErrNotRunning):
		code = http.StatusConflict
	}
	writeError(w, code, err.Error())
}
