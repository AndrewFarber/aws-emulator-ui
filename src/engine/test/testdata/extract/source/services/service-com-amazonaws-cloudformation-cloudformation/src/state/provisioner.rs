pub(super) const S3_BUCKET: &str = "AWS::S3::Bucket";
const NOT_RECOGNISED_BUT_NAMED: &str = "AWS::Made::Up";

/// The provisioner that owns a template resource type, or `None` for a type this emulator
/// leaves declared-only. Its types are constants defined elsewhere, not literals here.
pub(super) fn provisioner_for(resource_type: &str) -> Option<Provisioner> {
    match resource_type {
        KMS_KEY => Some(Provisioner::KmsKey),
        event_bridge::EVENTS_EVENT_BUS => {
            Some(Provisioner::EventBus)
        }
        _ => None,
    }
}
