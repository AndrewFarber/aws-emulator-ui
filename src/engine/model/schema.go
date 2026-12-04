package model

// SchemaID is a schema's ID in its cloud's model, such as the Smithy shape ID
// "com.amazonaws.s3#CORSRule".
type SchemaID string

// SchemaType is the closed set of schema types in docs/ontology.md.
type SchemaType string

// The schema types.
const (
	Structure SchemaType = "structure"
	Union     SchemaType = "union"
	List      SchemaType = "list"
	Map       SchemaType = "map"
	String    SchemaType = "string"
	Enum      SchemaType = "enum"
	Integer   SchemaType = "integer"
	Long      SchemaType = "long"
	Double    SchemaType = "double"
	Boolean   SchemaType = "boolean"
	Timestamp SchemaType = "timestamp"
	Blob      SchemaType = "blob"
	Document  SchemaType = "document"
)

// Location is where a member travels in the HTTP exchange: the closed set
// "Member location" in docs/ontology.md.
type Location string

// The member locations.
const (
	Body    Location = "body"
	Header  Location = "header"
	Query   Location = "query"
	URI     Location = "uri"
	Payload Location = "payload"
)

// Schema is any type in a model.
type Schema struct {
	ID   SchemaID   `json:"id"`
	Type SchemaType `json:"type"`
	// Members are a structure's or a union's members, in model order.
	Members []Member `json:"members,omitempty"`
	// Element is a list's element, or a map's value.
	Element SchemaID `json:"element,omitempty"`
	// Key is a map's key.
	Key SchemaID `json:"key,omitempty"`
	// Enum holds an enum's values.
	Enum        []string     `json:"enum,omitempty"`
	Constraints *Constraints `json:"constraints,omitempty"`
	// Streaming marks a blob or union sent as a stream, such as an object's
	// body, which a JSON call can't carry.
	Streaming bool   `json:"streaming,omitempty"`
	Docs      string `json:"docs,omitempty"`
}

// Member is a named field of a structure or union.
type Member struct {
	Name string `json:"name"`
	// Schema is the member's own schema: the type of its value.
	Schema   SchemaID `json:"schema"`
	Required bool     `json:"required,omitempty"`
	// Location is where the member travels; body when the model says nothing.
	Location Location `json:"location"`
	// WireName is the header or query parameter name, when it has one.
	WireName string `json:"wireName,omitempty"`
	Docs     string `json:"docs,omitempty"`
}

// Constraints limit a schema's values.
type Constraints struct {
	// MinLength and MaxLength bound a string's, list's or map's length.
	MinLength *int64 `json:"minLength,omitempty"`
	MaxLength *int64 `json:"maxLength,omitempty"`
	// Min and Max bound a number.
	Min     *float64 `json:"min,omitempty"`
	Max     *float64 `json:"max,omitempty"`
	Pattern string   `json:"pattern,omitempty"`
}
