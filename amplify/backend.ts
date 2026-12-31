import { defineBackend } from "@aws-amplify/backend";
import { Aspects, CfnResource } from "aws-cdk-lib";
import { data } from "./data/resource";

const backend = defineBackend({
  data
});

// Clamp synthesized CDK helper Lambdas (such as BucketDeployment 1536 MB) to 512 MB for AWS Free Plan limits.
Aspects.of(backend.stack.node.root).add({
  visit(node) {
    if (CfnResource.isCfnResource(node) && node.cfnResourceType === "AWS::Lambda::Function") {
      const fn = node as CfnResource & {
        memorySize?: number;
        ephemeralStorage?: { size?: number };
      };
      const isBucketDeploy =
        node.logicalId.includes("BucketDeployment") || node.node.id.includes("BucketDeployment");
      if ((typeof fn.memorySize === "number" && fn.memorySize > 512) || isBucketDeploy) {
        node.addPropertyOverride("MemorySize", 512);
      }
      if (
        fn.ephemeralStorage &&
        typeof fn.ephemeralStorage.size === "number" &&
        fn.ephemeralStorage.size > 512
      ) {
        node.addPropertyOverride("EphemeralStorage.Size", 512);
      }
    }
  }
});
