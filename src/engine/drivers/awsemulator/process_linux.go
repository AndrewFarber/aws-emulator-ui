//go:build linux

package awsemulator

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"syscall"
)

// childAttrs puts the emulator in its own process group, and has the kernel
// send it SIGTERM if slipwork dies without stopping it.
func childAttrs() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGTERM}
}

// groupListensOn reports whether a process in process group pgid holds a TCP
// socket listening on port, from /proc. known is false when /proc can't tell.
func groupListensOn(pgid, port int) (listening, known bool) {
	sockets := map[string]bool{} // "socket:[inode]", as /proc/<pid>/fd links read
	read := false
	for _, table := range []string{"/proc/net/tcp", "/proc/net/tcp6"} {
		data, err := os.ReadFile(table) //nolint:gosec // one of two fixed /proc paths
		if err != nil {
			continue
		}
		read = true
		for _, line := range strings.Split(string(data), "\n")[1:] {
			// sl local_address rem_address st tx:rx tr:when retrnsmt uid timeout inode
			f := strings.Fields(line)
			if len(f) < 10 || f[3] != "0A" { // 0A: LISTEN
				continue
			}
			i := strings.LastIndexByte(f[1], ':')
			p, err := strconv.ParseUint(f[1][i+1:], 16, 16)
			if i < 0 || err != nil || int(p) != port {
				continue
			}
			sockets["socket:["+f[9]+"]"] = true
		}
	}
	if !read {
		return false, false
	}
	if len(sockets) == 0 {
		return false, true
	}
	procs, err := os.ReadDir("/proc")
	if err != nil {
		return false, false
	}
	for _, e := range procs {
		pid, err := strconv.Atoi(e.Name())
		if err != nil {
			continue
		}
		if pg, err := syscall.Getpgid(pid); err != nil || pg != pgid {
			continue
		}
		dir := fmt.Sprintf("/proc/%d/fd", pid)
		fds, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, fd := range fds {
			if link, err := os.Readlink(dir + "/" + fd.Name()); err == nil && sockets[link] {
				return true, true
			}
		}
	}
	return false, true
}
