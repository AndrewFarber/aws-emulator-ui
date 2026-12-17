//! Which resource types a template may declare. Refused with
//! `Unrecognized resource types: [AWS::SWF::Domain]`:
const UNRECOGNIZED_EXAMPLE: &str = "Template format error: [\"AWS::SWF::Domain\"]";

const CDK_METADATA: &str = "AWS::CDK::Metadata";

pub const BUILT_IN_RESOURCE_TYPES: &[&str] = &[CDK_METADATA];

pub const AWS_RESOURCE_TYPES: &[&str] = &[
    "AWS::S3::Bucket",
    "AWS::Lambda::Function",
    "AWS::Glue::Job",
    "AWS::AppConfig::Environment",
    // Later releases list most entries as constants defined elsewhere; a comment
    // naming one, such as NOT_RECOGNISED_BUT_NAMED, adds nothing.
    KMS_KEY,
    event_bridge::EVENTS_EVENT_BUS,
];
