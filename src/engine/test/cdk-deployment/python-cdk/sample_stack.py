"""Sample stack exercising every common way CDK creates a custom resource."""

from pathlib import Path

from aws_cdk import (
    CfnOutput,
    CustomResource,
    Duration,
    RemovalPolicy,
    Stack,
)
from aws_cdk import aws_dynamodb as dynamodb
from aws_cdk import aws_lambda as lambda_
from aws_cdk import aws_s3 as s3
from aws_cdk import aws_s3_deployment as s3deploy
from aws_cdk import custom_resources as cr
from constructs import Construct

HERE = Path(__file__).parent


class SampleStack(Stack):
    def __init__(self, scope: Construct, construct_id: str, **kwargs) -> None:
        super().__init__(scope, construct_id, **kwargs)

        # 1. CDK built-in custom resource (Node.js): empties the bucket on delete.
        bucket = s3.Bucket(
            self,
            "Bucket",
            removal_policy=RemovalPolicy.DESTROY,
            auto_delete_objects=True,
        )

        # 2. CDK built-in custom resource (Python, with the AWS CLI layer):
        #    copies local files into the bucket.
        s3deploy.BucketDeployment(
            self,
            "Deploy",
            sources=[s3deploy.Source.asset(str(HERE / "assets"))],
            destination_bucket=bucket,
        )

        # 3. AwsCustomResource (Node.js): an arbitrary SDK call, here a seed item.
        table = dynamodb.Table(
            self,
            "Table",
            partition_key=dynamodb.Attribute(name="pk", type=dynamodb.AttributeType.STRING),
            removal_policy=RemovalPolicy.DESTROY,
        )
        cr.AwsCustomResource(
            self,
            "SeedItem",
            on_create=cr.AwsSdkCall(
                service="DynamoDB",
                action="putItem",
                parameters={
                    "TableName": table.table_name,
                    "Item": {"pk": {"S": "seed"}, "msg": {"S": "hello from AwsCustomResource"}},
                },
                physical_resource_id=cr.PhysicalResourceId.of("seed-item"),
            ),
            policy=cr.AwsCustomResourcePolicy.from_sdk_calls(resources=[table.table_arn]),
        )

        # 4. Your own cr.Provider with a Python on_event handler.
        on_event = lambda_.Function(
            self,
            "GreeterFn",
            runtime=lambda_.Runtime.PYTHON_3_12,
            handler="index.on_event",
            code=lambda_.Code.from_asset(str(HERE / "greeter")),
            timeout=Duration.seconds(30),
        )
        # Function implements IFunction; pyright misreads jsii's generated protocol stubs.
        provider = cr.Provider(
            self,
            "GreeterProvider",
            on_event_handler=on_event,  # pyright: ignore[reportArgumentType]
        )
        greeting = CustomResource(
            self,
            "Greeting",
            service_token=provider.service_token,
            properties={"Name": "emulator"},
        )

        CfnOutput(self, "BucketName", value=bucket.bucket_name)
        CfnOutput(self, "TableName", value=table.table_name)
        CfnOutput(self, "GreetingOutput", value=greeting.get_att_string("Greeting"))
