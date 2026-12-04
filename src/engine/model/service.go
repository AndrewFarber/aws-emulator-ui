package model

import (
	"slices"
	"strings"
)

// ServiceID names one API of a cloud, such as "s3". It is unique within its
// cloud; for AWS it is the Smithy sdkId, lowercased, without spaces.
type ServiceID string

// Service is one API of a cloud, as one release accepts it: its operations
// and every schema they use.
type Service struct {
	ID    ServiceID `json:"id"`
	Cloud Cloud     `json:"cloud"`
	// Name is for people, such as "Amazon Simple Storage Service".
	Name string `json:"name"`
	// Protocol is the cloud's wire protocol for the service, such as "restXml".
	Protocol   string `json:"protocol"`
	APIVersion string `json:"apiVersion"`
	Docs       string `json:"docs,omitempty"`
	// Operations are ordered by name.
	Operations []Operation `json:"operations"`
	// Schemas holds every schema the operations reach, by ID.
	Schemas map[SchemaID]Schema `json:"schemas"`
}

// Operation returns the service's operation with the given name.
func (s *Service) Operation(name string) (Operation, bool) {
	index, found := slices.BinarySearchFunc(s.Operations, name, func(o Operation, name string) int {
		return strings.Compare(o.Name, name)
	})
	if !found {
		return Operation{}, false
	}
	return s.Operations[index], true
}

// Operation is one call in a service.
type Operation struct {
	// Name is unique within the service, such as "PutBucketCors".
	Name string `json:"name"`
	// Input is the schema the operation takes; empty when it takes none.
	Input SchemaID `json:"input,omitempty"`
	// Output is the schema it returns; empty when it returns none.
	Output SchemaID `json:"output,omitempty"`
	// Errors are the error schemas it declares.
	Errors     []SchemaID  `json:"errors,omitempty"`
	Pagination *Pagination `json:"pagination,omitempty"`
	Docs       string      `json:"docs,omitempty"`
}

// Pagination names the members an operation pages with.
type Pagination struct {
	// InputToken is the input member that asks for the next page.
	InputToken string `json:"inputToken,omitempty"`
	// OutputToken is the output member that holds the next page's token.
	OutputToken string `json:"outputToken,omitempty"`
	// Items is the output member holding the page's items.
	Items string `json:"items,omitempty"`
	// PageSize is the input member that limits a page.
	PageSize string `json:"pageSize,omitempty"`
}
