// Package aws holds what is specific to the AWS cloud and shared by its
// drivers and its invoker. Core packages never import it (ontology rule 13).
package aws

import (
	awssdk "github.com/aws/aws-sdk-go-v2/aws"

	"github.com/AndrewFarber/slipwork/src/engine/model"
)

// Cloud is the AWS cloud.
const Cloud model.Cloud = "aws"

// Conn reaches an instance that speaks the AWS API. A driver returns it from
// Instance.Conn; only the AWS invoker reads it.
type Conn struct {
	// Config is an SDK config pointed at the instance: base endpoint, region,
	// static keys, and an HTTP client that trusts the instance's CA.
	Config awssdk.Config
}

// Cloud reports that this connection speaks the AWS API.
func (Conn) Cloud() model.Cloud {
	return Cloud
}
