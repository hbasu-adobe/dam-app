/*
Copyright 2025 Adobe. All rights reserved.
This file is licensed to you under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License. You may obtain a copy
of the License at http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software distributed under
the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
OF ANY KIND, either express or implied. See the License for the specific language
governing permissions and limitations under the License.
*/

const { Core } = require("@adobe/aio-sdk");
const { errorResponse, ValidationError } = require("../utils");

// S3 Provider
const S3DamProvider = require("./provider/s3/S3DamProvider");

// Veeva Vault Provider
const VeevaDamProvider = require("./provider/veeva/VeevaDamProvider");

// GCP Storage Provider
const GcpDamProvider = require("./provider/gcp/GcpDamProvider");

exports.main = async (params, context) => {
  const logger = Core.Logger("main", { level: params.LOG_LEVEL || "info" });
  const actionType = params.actionType || "search";
  
  // Choose provider based on environment variable or default to Veeva
  const providerType = params.PROVIDER_TYPE || "veeva";
  
  // Extract runtime URL from context
  let runtimeUrl = null;
  if (context && context.ow && context.ow.actionName) {
    // Construct the runtime URL from the action name
    const actionName = context.ow.actionName;
    const baseUrl = actionName.replace(/\/[^\/]+$/, ''); // Remove the action name to get base URL
    runtimeUrl = baseUrl;
  }
  
  let damProvider;
  
  if (providerType === "s3") {
    damProvider = new S3DamProvider(params, logger);
  } else if (providerType === "gcp") {
    damProvider = new GcpDamProvider(params, logger);
  } else {
    damProvider = new VeevaDamProvider(params, logger, runtimeUrl); // Default to Veeva
  }

  try {
    switch (actionType) {
      case "search":
        return await damProvider.searchAssets(params);
      case "getUrl":
        return await damProvider.getAssetUrl(params);
      case "getMetadata":
        return await damProvider.getAssetMetadata(params);
      default:
        return errorResponse(
          400,
          `Unsupported action type: ${actionType}`,
          logger
        );
    }
  } catch (err) {
    if (err instanceof ValidationError) {
      // parameter validation failed
      return errorResponse(400, err.message, logger);
    }
    logger.error(err);
    return errorResponse(500, "Internal server error: " + err.message, logger);
  }
};
