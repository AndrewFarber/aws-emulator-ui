// Package instance tracks running copies of products: the instances the
// engine can call. A Driver knows one product; the Registry holds instances
// by ID and enforces the ownership rules in docs/ontology.md.
//
// It is cloud-neutral (ontology rule 13): a cloud's specifics live in its
// driver and its clouds/ package.
package instance

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// Product names software that implements a cloud's services locally, such
// as "aws-emulator". It is also the name of the product's driver.
type Product string

// productPattern is a lowercase name: letters and digits, joined by hyphens.
var productPattern = regexp.MustCompile(`^[a-z][a-z0-9]*(-[a-z0-9]+)*$`)

// Valid reports whether p is a well-formed product name.
func (p Product) Valid() bool {
	return productPattern.MatchString(string(p))
}

// ID identifies an instance as "<product>:<port>", such as
// "aws-emulator:9297". Build one with NewID and read one with ParseID
// (ontology rule 10).
type ID string

// highestPort is the largest TCP port number.
const highestPort = 65535

// NewID returns the ID of the instance of product p on port.
func NewID(p Product, port int) (ID, error) {
	if !p.Valid() {
		return "", fmt.Errorf("product %q: not a lowercase name", p)
	}
	if port < 1 || port > highestPort {
		return "", fmt.Errorf("port %d: not between 1 and %d", port, highestPort)
	}
	return ID(string(p) + ":" + strconv.Itoa(port)), nil
}

// ParseID checks that s is a well-formed instance ID and returns it.
func ParseID(s string) (ID, error) {
	product, portText, found := strings.Cut(s, ":")
	if !found {
		return "", fmt.Errorf("instance ID %q: want <product>:<port>", s)
	}
	port, err := strconv.Atoi(portText)
	if err != nil {
		return "", fmt.Errorf("instance ID %q: port %q is not a number", s, portText)
	}
	id, err := NewID(Product(product), port)
	if err != nil {
		return "", fmt.Errorf("instance ID %q: %w", s, err)
	}
	return id, nil
}

// Product returns the product part of the ID.
func (id ID) Product() Product {
	product, _, _ := strings.Cut(string(id), ":")
	return Product(product)
}

// Port returns the port part of the ID, or 0 if the ID is malformed.
func (id ID) Port() int {
	_, portText, _ := strings.Cut(string(id), ":")
	port, err := strconv.Atoi(portText)
	if err != nil {
		return 0
	}
	return port
}

// Release is one version of a product, written "<product>@<version>".
type Release struct {
	Product Product `json:"product"`
	Version string  `json:"version"`
}

// String returns the release as "<product>@<version>", or "" for the zero
// Release, which stands for an unknown release.
func (r Release) String() string {
	if r.Version == "" {
		return ""
	}
	return string(r.Product) + "@" + r.Version
}
