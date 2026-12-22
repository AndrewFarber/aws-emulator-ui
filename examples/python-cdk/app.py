#!/usr/bin/env python3
import aws_cdk as cdk
from sample_stack import SampleStack

app = cdk.App()
SampleStack(app, "SampleStack", env=cdk.Environment(account="000000000000", region="us-east-1"))
app.synth()
