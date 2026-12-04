def on_event(event, context):
    print("event:", event)
    name = event["ResourceProperties"].get("Name", "world")
    if event["RequestType"] in ("Create", "Update"):
        return {
            "PhysicalResourceId": f"greeting-{name}",
            "Data": {"Greeting": f"hello, {name}"},
        }
    return {"PhysicalResourceId": event["PhysicalResourceId"]}
