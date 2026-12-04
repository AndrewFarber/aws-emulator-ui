// Package cdk prepares a synthesized CDK cloud assembly (cdk.out) for AWS
// Emulator; the official CDK CLI then deploys it.
package cdk

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

// customType matches the CloudFormation types CDK uses for custom resources.
var customType = regexp.MustCompile(`^(Custom::.+|AWS::CloudFormation::CustomResource)$`)

// subRef matches ${LogicalId} and ${LogicalId.Attr} inside Fn::Sub strings;
// group 2 is the attribute.
var subRef = regexp.MustCompile(`\$\{([A-Za-z0-9]+)(?:\.([^}]*))?\}`)

// nestedStackType is the CloudFormation type of a nested stack resource.
const nestedStackType = "AWS::CloudFormation::Stack"

// StrippedResource is one custom resource removed from (or kept in) a template.
type StrippedResource struct {
	Template  string // template path, relative to the assembly root
	LogicalID string
	Type      string
}

// DroppedOutput is a stack Output removed because it used a stripped resource.
type DroppedOutput struct {
	Template string
	OutputID string
}

// Blocker is a resource or Output that still needs a stripped custom
// resource's value, so the assembly cannot be deployed without it.
type Blocker struct {
	Template string
	// LogicalID is a resource's logical ID, or "Outputs.<id>" for an Output.
	LogicalID string
	// Uses lists the stripped custom resources it references, or
	// "<NestedStack>.Outputs.<id>" for a nested stack Output that was dropped.
	Uses []string
	// Reason says why an Output blocks instead of being dropped; empty for
	// resources.
	Reason string
}

// StripReport says what StripAssembly changed.
type StripReport struct {
	Stripped []StrippedResource
	Kept     []StrippedResource // custom resources left in place by keep
	Dropped  []DroppedOutput
	Blockers []Blocker
}

// ErrBlocked is returned when something depends on a stripped custom resource.
var ErrBlocked = errors.New("resources depend on stripped custom resources")

// ErrUnknownKeep is returned when a logical ID to keep names no custom
// resource in the assembly (most likely a typo, which would otherwise strip
// the resource it meant to keep).
var ErrUnknownKeep = errors.New("--keep names no custom resource")

// MarkerFile is written into every assembly StripAssembly produces. An
// existing destination is only replaced if it is empty or holds this file, so
// a mistyped destination never deletes unrelated data.
const MarkerFile = ".slipwork-stripped"

// StripAssembly copies the cloud assembly at src to dst, then removes every
// custom resource from every template in dst, nested stacks included. Custom
// resources whose logical ID is in keep are left alone; every ID in keep must
// name a custom resource somewhere in the assembly.
//
// dst must not be src, inside src, or contain src. If dst exists it must be a
// directory that is empty or was produced by StripAssembly (it holds
// MarkerFile); it is then replaced.
//
// It also drops the stripped resources from other resources' DependsOn and
// drops stack Outputs that reference them, following dropped nested stack
// Outputs into their parent templates. If any resource still references a
// stripped resource or a dropped nested Output, or a dropped Output is
// exported (another stack may import it), the report lists it and the error
// wraps ErrBlocked.
//
// On any error, dst is removed: a half-stripped assembly is never left behind
// to be deployed by mistake.
//
// The functions, roles and layers backing the custom resources are left in
// place: they deploy fine and nothing invokes them.
func StripAssembly(src, dst string, keep []string) (report StripReport, err error) {
	if info, statErr := os.Stat(filepath.Join(src, "manifest.json")); statErr != nil || !info.Mode().IsRegular() {
		return report, fmt.Errorf("%s is not a cloud assembly (no manifest.json)", src)
	}
	if err := checkDestination(src, dst); err != nil {
		return report, err
	}
	if err := os.RemoveAll(dst); err != nil {
		return report, err
	}
	// dst is ours from here on.
	defer func() {
		if err != nil {
			err = errors.Join(err, os.RemoveAll(dst))
		}
	}()
	if err := copyTree(src, dst); err != nil {
		return report, fmt.Errorf("copy assembly: %w", err)
	}
	if err := os.WriteFile(filepath.Join(dst, MarkerFile), nil, 0o600); err != nil {
		return report, err
	}

	keepSet := make(map[string]bool, len(keep))
	for _, id := range keep {
		keepSet[id] = true
	}

	paths, err := findTemplates(dst)
	if err != nil {
		return report, err
	}
	docs := make([]*templateDoc, 0, len(paths))
	for _, path := range paths {
		rel, err := filepath.Rel(dst, path)
		if err != nil {
			return report, err
		}
		tpl, perm, err := readTemplate(path)
		if err != nil {
			return report, fmt.Errorf("%s: %w", rel, err)
		}
		changed := StripTemplate(tpl, rel, keepSet, &report)
		docs = append(docs, &templateDoc{path: path, rel: rel, tpl: tpl, perm: perm, changed: changed})
	}
	checkNestedOutputs(docs, &report)

	var errs []error
	if unknown := unknownKeeps(keep, report.Kept); len(unknown) > 0 {
		errs = append(errs, fmt.Errorf("%w: %s", ErrUnknownKeep, strings.Join(unknown, ", ")))
	}
	if len(report.Blockers) > 0 {
		errs = append(errs, ErrBlocked)
	}
	if len(errs) > 0 {
		return report, errors.Join(errs...)
	}

	for _, doc := range docs {
		if !doc.changed {
			continue
		}
		if err := writeTemplate(doc.path, doc.tpl, doc.perm); err != nil {
			return report, fmt.Errorf("%s: %w", doc.rel, err)
		}
	}
	return report, nil
}

// templateDoc is one parsed template file of the assembly being stripped.
type templateDoc struct {
	path    string
	rel     string // relative to the assembly root
	tpl     map[string]any
	perm    fs.FileMode
	changed bool
}

// findTemplates returns, sorted, the stack templates under root. Asset
// directories (asset.*) are skipped: their contents are Lambda code and files
// to upload, never templates to strip, even when a file there happens to be
// named *.template.json.
//
// Symlinked templates are included: writeTemplate replaces the link with a
// stripped regular file, never writing through it.
func findTemplates(root string) ([]string, error) {
	var templates []string
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && path != root && strings.HasPrefix(d.Name(), "asset.") {
			return filepath.SkipDir
		}
		if !d.IsDir() && strings.HasSuffix(d.Name(), ".template.json") {
			templates = append(templates, path)
		}
		return nil
	})
	slices.Sort(templates)
	return templates, err
}

func readTemplate(path string) (map[string]any, fs.FileMode, error) {
	info, err := os.Stat(path) // follows a symlink to the real template
	if err != nil {
		return nil, 0, err
	}
	// path is in the assembly copy; if it is a symlink, it points where the
	// source assembly's link did (see copyTree).
	raw, err := os.ReadFile(path) //nolint:gosec // see above
	if err != nil {
		return nil, 0, err
	}
	var tpl map[string]any
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber() // keep numbers exactly as written
	if err := dec.Decode(&tpl); err != nil {
		return nil, 0, fmt.Errorf("parse template: %w", err)
	}
	return tpl, info.Mode().Perm(), nil
}

// writeTemplate replaces the file at path with tpl, atomically. If path is a
// symlink, the link itself is replaced; the file it points to (possibly in the
// source assembly) is never written.
func writeTemplate(path string, tpl map[string]any, perm fs.FileMode) (err error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false) // keep <, > and & readable (inline code, IAM conditions)
	enc.SetIndent("", " ")
	if err := enc.Encode(tpl); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".slipwork-*.tmp")
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = os.Remove(tmp.Name()) // best effort; the caller removes the whole assembly anyway
		}
	}()
	if _, err := tmp.Write(buf.Bytes()); err != nil {
		return errors.Join(err, tmp.Close())
	}
	if err := tmp.Chmod(perm); err != nil {
		return errors.Join(err, tmp.Close())
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// StripTemplate removes custom resources from one parsed template in place,
// recording what it did in report. It returns whether the template changed.
//
// It sees only this template: StripAssembly also follows dropped Outputs of
// nested stacks into their parents.
func StripTemplate(tpl map[string]any, rel string, keep map[string]bool, report *StripReport) bool {
	resources, _ := tpl["Resources"].(map[string]any)
	stripped := map[string]bool{}
	for _, id := range slices.Sorted(maps.Keys(resources)) {
		res, _ := resources[id].(map[string]any)
		typ, _ := res["Type"].(string)
		if !customType.MatchString(typ) {
			continue
		}
		r := StrippedResource{Template: rel, LogicalID: id, Type: typ}
		if keep[id] {
			report.Kept = append(report.Kept, r)
			continue
		}
		stripped[id] = true
		report.Stripped = append(report.Stripped, r)
	}
	if len(stripped) == 0 {
		return false
	}
	for id := range stripped {
		delete(resources, id)
	}

	for _, id := range slices.Sorted(maps.Keys(resources)) {
		res, _ := resources[id].(map[string]any)
		if res == nil {
			continue
		}
		switch deps := res["DependsOn"].(type) {
		case string:
			if stripped[deps] {
				delete(res, "DependsOn")
			}
		case []any:
			var remaining []any
			for _, d := range deps {
				if s, ok := d.(string); !ok || !stripped[s] {
					remaining = append(remaining, d)
				}
			}
			if len(remaining) == 0 {
				delete(res, "DependsOn")
			} else {
				res["DependsOn"] = remaining
			}
		}
		body := make(map[string]any, len(res))
		for k, v := range res {
			if k != "DependsOn" {
				body[k] = v
			}
		}
		if uses := References(body, stripped); len(uses) > 0 {
			report.Blockers = append(report.Blockers, Blocker{Template: rel, LogicalID: id, Uses: uses})
		}
	}

	if outputs, ok := tpl["Outputs"].(map[string]any); ok {
		for _, id := range slices.Sorted(maps.Keys(outputs)) {
			uses := References(outputs[id], stripped)
			if len(uses) == 0 {
				continue
			}
			if exported(outputs[id]) {
				report.Blockers = append(report.Blockers, Blocker{
					Template: rel, LogicalID: "Outputs." + id, Uses: uses, Reason: exportedReason,
				})
				continue
			}
			delete(outputs, id)
			report.Dropped = append(report.Dropped, DroppedOutput{Template: rel, OutputID: id})
		}
	}
	return true
}

const exportedReason = "exported: another stack may import it"

func exported(output any) bool {
	o, _ := output.(map[string]any)
	_, ok := o["Export"]
	return ok
}

// checkNestedOutputs follows dropped Outputs of nested stack templates into
// the templates that deploy them. A resource that reads one
// (Fn::GetAtt [Stack, Outputs.X]) becomes a blocker; an Output that reads one
// is dropped too, which may in turn affect its own parent, so this repeats
// until nothing changes.
func checkNestedOutputs(docs []*templateDoc, report *StripReport) {
	dropped := map[string]map[string]bool{} // template rel -> dropped Output IDs
	addDropped := func(rel, id string) {
		if dropped[rel] == nil {
			dropped[rel] = map[string]bool{}
		}
		dropped[rel][id] = true
	}
	for _, d := range report.Dropped {
		addDropped(d.Template, d.OutputID)
	}
	blocked := map[string]bool{} // rel + "\x00" + logical ID, reported once

	for changed := true; changed; {
		changed = false
		for _, doc := range docs {
			resources, _ := doc.tpl["Resources"].(map[string]any)
			nested := nestedDropped(doc.rel, resources, dropped)
			if len(nested) == 0 {
				continue
			}
			block := func(b Blocker) {
				if key := doc.rel + "\x00" + b.LogicalID; !blocked[key] {
					blocked[key] = true
					report.Blockers = append(report.Blockers, b)
				}
			}
			for _, id := range slices.Sorted(maps.Keys(resources)) {
				if uses := nestedOutputRefs(resources[id], nested); len(uses) > 0 {
					block(Blocker{Template: doc.rel, LogicalID: id, Uses: uses})
				}
			}
			outputs, _ := doc.tpl["Outputs"].(map[string]any)
			for _, id := range slices.Sorted(maps.Keys(outputs)) {
				uses := nestedOutputRefs(outputs[id], nested)
				if len(uses) == 0 {
					continue
				}
				if exported(outputs[id]) {
					block(Blocker{Template: doc.rel, LogicalID: "Outputs." + id, Uses: uses, Reason: exportedReason})
					continue
				}
				delete(outputs, id)
				report.Dropped = append(report.Dropped, DroppedOutput{Template: doc.rel, OutputID: id})
				addDropped(doc.rel, id)
				doc.changed, changed = true, true
			}
		}
	}
}

// nestedDropped maps each nested stack resource in a template to the Outputs
// dropped from the template it deploys. CDK names that template in the
// resource's aws:asset:path metadata; without it, every dropped Output in the
// assembly is assumed to be possible.
func nestedDropped(rel string, resources map[string]any, dropped map[string]map[string]bool) map[string]map[string]bool {
	if len(dropped) == 0 {
		return nil
	}
	nested := map[string]map[string]bool{}
	for id, r := range resources {
		res, _ := r.(map[string]any)
		if typ, _ := res["Type"].(string); typ != nestedStackType {
			continue
		}
		meta, _ := res["Metadata"].(map[string]any)
		if p, ok := meta["aws:asset:path"].(string); ok && p != "" {
			if outs := dropped[filepath.Join(filepath.Dir(rel), p)]; len(outs) > 0 {
				nested[id] = outs
			}
			continue
		}
		all := map[string]bool{}
		for _, outs := range dropped {
			maps.Copy(all, outs)
		}
		nested[id] = all
	}
	return nested
}

// nestedOutputRefs returns, sorted, the "Stack.Outputs.X" references in node
// to Outputs listed in nested (nested stack logical ID -> Output IDs).
func nestedOutputRefs(node any, nested map[string]map[string]bool) []string {
	found := map[string]bool{}
	walkRefs(node, func(id, attr string) {
		if out, ok := strings.CutPrefix(attr, "Outputs."); ok && nested[id][out] {
			found[id+"."+attr] = true
		}
	})
	return slices.Sorted(maps.Keys(found))
}

// References returns, sorted, the logical IDs in ids that node refers to via
// Ref, Fn::GetAtt (list or "Id.Attr" form) or Fn::Sub. In Fn::Sub's list form,
// names defined in its variable map shadow logical IDs.
func References(node any, ids map[string]bool) []string {
	found := map[string]bool{}
	walkRefs(node, func(id, _ string) {
		if ids[id] {
			found[id] = true
		}
	})
	return slices.Sorted(maps.Keys(found))
}

// walkRefs calls visit for every reference in node: Ref (attr is empty),
// Fn::GetAtt and Fn::Sub's ${Id} / ${Id.Attr}, skipping Fn::Sub names that its
// variable map defines.
func walkRefs(node any, visit func(id, attr string)) {
	switch v := node.(type) {
	case map[string]any:
		if ref, ok := v["Ref"].(string); ok {
			visit(ref, "")
		}
		switch g := v["Fn::GetAtt"].(type) {
		case []any:
			if len(g) > 0 {
				id, _ := g[0].(string)
				var attr string
				if len(g) > 1 {
					attr, _ = g[1].(string)
				}
				visit(id, attr)
			}
		case string:
			id, attr, _ := strings.Cut(g, ".")
			visit(id, attr)
		}
		if sub, ok := v["Fn::Sub"]; ok {
			var text string
			local := map[string]bool{}
			switch s := sub.(type) {
			case string:
				text = s
			case []any:
				if len(s) > 0 {
					text, _ = s[0].(string)
				}
				if len(s) > 1 {
					if vars, ok := s[1].(map[string]any); ok {
						for k := range vars {
							local[k] = true
						}
					}
				}
			}
			for _, m := range subRef.FindAllStringSubmatch(text, -1) {
				if !local[m[1]] {
					visit(m[1], m[2])
				}
			}
		}
		for _, child := range v {
			walkRefs(child, visit)
		}
	case []any:
		for _, child := range v {
			walkRefs(child, visit)
		}
	}
}

// unknownKeeps returns, sorted and deduplicated, the IDs in keep that match no
// kept custom resource.
func unknownKeeps(keep []string, kept []StrippedResource) []string {
	matched := map[string]bool{}
	for _, k := range kept {
		matched[k.LogicalID] = true
	}
	unknown := map[string]bool{}
	for _, id := range keep {
		if !matched[id] {
			unknown[id] = true
		}
	}
	return slices.Sorted(maps.Keys(unknown))
}

// checkDestination refuses destinations that would destroy the source or
// unrelated data: the source itself, a path inside it or containing it, a
// non-directory, or a non-empty directory StripAssembly did not create.
func checkDestination(src, dst string) error {
	srcPath, err := resolve(src)
	if err != nil {
		return err
	}
	dstPath, err := resolve(dst)
	if err != nil {
		return err
	}
	// Compare names, then files: on a case-insensitive filesystem (macOS)
	// "cdk.out" and "CDK.OUT" differ as names but are one directory.
	dstIsSrc, dstInSrc := fileWithin(srcPath, dstPath)
	_, srcInDst := fileWithin(dstPath, srcPath)
	switch {
	case srcPath == dstPath || dstIsSrc:
		return fmt.Errorf("destination %s is the source assembly", dst)
	case within(srcPath, dstPath) || dstInSrc:
		return fmt.Errorf("destination %s is inside the source assembly %s", dst, src)
	case within(dstPath, srcPath) || srcInDst:
		return fmt.Errorf("destination %s contains the source assembly %s", dst, src)
	}

	info, err := os.Lstat(dst)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("destination %s exists and is not a directory", dst)
	}
	entries, err := os.ReadDir(dst)
	if err != nil {
		return err
	}
	if len(entries) == 0 {
		return nil
	}
	if _, err := os.Stat(filepath.Join(dst, MarkerFile)); err != nil {
		return fmt.Errorf("refusing to replace %s: it is not empty and was not created by slipwork (no %s)", dst, MarkerFile)
	}
	return nil
}

// resolve returns p as an absolute path with symlinks resolved. If p does not
// exist yet, its nearest existing ancestor is resolved instead.
func resolve(p string) (string, error) {
	abs, err := filepath.Abs(p)
	if err != nil {
		return "", err
	}
	var missing []string
	for {
		resolved, err := filepath.EvalSymlinks(abs)
		if err == nil {
			return filepath.Join(append([]string{resolved}, missing...)...), nil
		}
		if !errors.Is(err, fs.ErrNotExist) {
			return "", err
		}
		parent := filepath.Dir(abs)
		if parent == abs {
			return "", err
		}
		missing = append([]string{filepath.Base(abs)}, missing...)
		abs = parent
	}
}

// within reports whether path is strictly inside dir. Both must be clean and
// absolute.
func within(dir, path string) bool {
	rel, err := filepath.Rel(dir, path)
	if err != nil || rel == "." {
		return false
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// fileWithin compares files, not names: same reports whether path is the
// directory dir, and inside whether one of path's existing ancestors is. Both
// must be absolute and resolved; path's missing trailing parts are skipped.
func fileWithin(dir, path string) (same, inside bool) {
	dirInfo, err := os.Stat(dir)
	if err != nil {
		return false, false
	}
	for p := path; ; {
		if info, err := os.Stat(p); err == nil && os.SameFile(dirInfo, info) {
			return p == path, p != path
		}
		parent := filepath.Dir(p)
		if parent == p {
			return false, false
		}
		p = parent
	}
}

// copyTree copies src to a new directory dst, preserving symlinks (as links)
// and permissions. Every read goes through an os.Root on src and every write
// through an os.Root on dst, so a path swapped for a symlink mid-copy cannot
// make it read or write outside those two trees.
//
// A relative symlink whose target leaves src is made absolute in the copy, so
// it still points where the original did.
func copyTree(src, dst string) (err error) {
	srcPath, err := resolve(src)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o750); err != nil {
		return err
	}
	if err := os.Mkdir(dst, 0o700); err != nil {
		return err
	}
	srcRoot, err := os.OpenRoot(src)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, srcRoot.Close()) }()
	dstRoot, err := os.OpenRoot(dst)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, dstRoot.Close()) }()

	return fs.WalkDir(srcRoot.FS(), ".", func(rel string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		perm := info.Mode().Perm()
		switch {
		case d.Type()&fs.ModeSymlink != 0:
			link, err := srcRoot.Readlink(rel)
			if err != nil {
				return err
			}
			return dstRoot.Symlink(retarget(srcPath, rel, link), rel)
		case d.IsDir() && rel == ".":
			return dstRoot.Chmod(".", perm|0o700)
		case d.IsDir():
			// Chmod after Mkdir: Mkdir's mode is filtered by the umask.
			if err := dstRoot.Mkdir(rel, perm|0o700); err != nil {
				return err
			}
			return dstRoot.Chmod(rel, perm|0o700)
		case info.Mode().IsRegular():
			return copyFile(srcRoot, dstRoot, rel, perm)
		default:
			return fmt.Errorf("%s: unsupported file type %v", rel, info.Mode().Type())
		}
	})
}

// retarget returns the target for the copy of symlink rel (relative to the
// tree root at root) whose target is link. Absolute targets, and relative ones
// that stay inside the tree, mean the same in the copy; a relative target that
// leaves the tree is made absolute.
func retarget(root, rel, link string) string {
	if filepath.IsAbs(link) || filepath.IsLocal(filepath.Join(filepath.Dir(rel), link)) {
		return link
	}
	return filepath.Join(root, filepath.Dir(rel), link)
}

// copyFile copies the regular file rel from one root to the other.
func copyFile(srcRoot, dstRoot *os.Root, rel string, perm fs.FileMode) error {
	in, err := srcRoot.Open(rel)
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }() // read-only: a close error loses nothing
	out, err := dstRoot.OpenFile(rel, os.O_CREATE|os.O_EXCL|os.O_WRONLY, perm)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		return errors.Join(err, out.Close())
	}
	// Chmod explicitly: OpenFile's mode is filtered by the umask.
	if err := out.Chmod(perm); err != nil {
		return errors.Join(err, out.Close())
	}
	return out.Close()
}
