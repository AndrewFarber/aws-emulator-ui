package model

// ServiceID names one API of a cloud, such as "s3". It is unique within its
// cloud; for AWS it is the Smithy sdkId, lowercased, without spaces.
type ServiceID string
