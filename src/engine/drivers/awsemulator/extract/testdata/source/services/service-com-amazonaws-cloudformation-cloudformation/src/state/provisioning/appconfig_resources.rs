//! Creates the types it names by constant, defined elsewhere. A comment
//! naming one, such as GLUE_JOB, doesn't make it created.

fn kind_for(resource_type: &str) -> Option<Kind> {
    match resource_type {
        APPCONFIG_ENVIRONMENT => Some(Kind::Environment),
        _ => None,
    }
}
