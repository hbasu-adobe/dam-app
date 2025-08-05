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

const { Storage } = require("@google-cloud/storage");
const DamProvider = require("../DamProvider");

class GcpDamProvider extends DamProvider {
  constructor(params, logger) {
    super(params, logger);
    
    // Initialize GCP Storage client
    const storageOptions = {
      projectId: params.GCP_PROJECT_ID,
    };

    // Handle authentication via service account key or default credentials
    if (params.GCP_SERVICE_ACCOUNT_KEY) {
      try {
        // Parse service account key if provided as string
        const serviceAccountKey = typeof params.GCP_SERVICE_ACCOUNT_KEY === 'string' 
          ? JSON.parse(params.GCP_SERVICE_ACCOUNT_KEY)
          : params.GCP_SERVICE_ACCOUNT_KEY;
        storageOptions.credentials = serviceAccountKey;
      } catch (error) {
        this.logger.error('Failed to parse GCP service account key:', error);
        throw new Error('Invalid GCP service account key format');
      }
    }
    // If no explicit key, will use Application Default Credentials or GOOGLE_APPLICATION_CREDENTIALS

    this.storage = new Storage(storageOptions);
    this.bucketName = params.GCP_BUCKET_NAME;
    this.bucket = this.storage.bucket(this.bucketName);
  }

  async getGcpSignedUrl(fileName) {
    try {
      const file = this.bucket.file(fileName);
      
      const options = {
        version: 'v4',
        action: 'read',
        expires: Date.now() + 3600 * 1000, // 1 hour
      };

      const [url] = await file.getSignedUrl(options);
      return url;
    } catch (error) {
      this.logger.error(`Error generating signed URL for ${fileName}:`, error);
      throw error;
    }
  }

  async getThumbnailUrl(fileName) {
    try {
      // Generate thumbnail path (similar to S3 pattern)
      const thumbnailFileName = "thumbnails/" + fileName.replace('assets/', '').replace(/\.[^/.]+$/, ".jpg");
      return await this.getGcpSignedUrl(thumbnailFileName);
    } catch (error) {
      this.logger.warn(`Thumbnail not found for ${fileName}, returning empty string`);
      return ''; // Return empty string if thumbnail doesn't exist
    }
  }

  async searchAssets(params) {
    this.logger.info("Searching assets in GCP Storage");
    
    try {
      const options = {
        prefix: 'assets/',
        maxResults: parseInt(params.limit) || 100,
      };

      const [files] = await this.bucket.getFiles(options);
      
      // Filter out directories (files ending with '/')
      const assetFiles = files.filter(file => !file.name.endsWith('/'));
      
      this.logger.info(`Found ${assetFiles.length} assets in GCP Storage`);

      const assets = await Promise.all(
        assetFiles.map(async (file) => {
          try {
            // Get file metadata
            const [metadata] = await file.getMetadata();
            
            // Generate signed URLs
            const originalUrl = await this.getGcpSignedUrl(file.name);
            const thumbnailUrl = await this.getThumbnailUrl(file.name);
            
            return {
              id: file.name,
              name: file.name.split("/").pop() || "Unknown",
              fileType: file.name.split(".").pop()?.toUpperCase() || "UNKNOWN",
              size: parseInt(metadata.size) || 0,
              thumbnailUrl: thumbnailUrl,
              url: originalUrl,
              dateCreated: metadata.timeCreated || new Date().toISOString(),
              dateModified: metadata.updated || new Date().toISOString(),
              metadata: {
                contentType: metadata.contentType,
                size: parseInt(metadata.size) || 0,
                etag: metadata.etag,
                generation: metadata.generation,
                storageClass: metadata.storageClass,
                ...metadata.metadata, // Custom metadata
              },
            };
          } catch (error) {
            this.logger.error(`Error processing asset ${file.name}:`, error);
            return null;
          }
        })
      );

      // Filter out null results from failed asset processing
      const validAssets = assets.filter(asset => asset !== null);

      return {
        statusCode: 200,
        body: { 
          assets: validAssets,
          availableFileTypes: [...new Set(validAssets.map(asset => asset.fileType).filter(type => type && type !== 'UNKNOWN'))].sort()
        },
      };
    } catch (error) {
      this.logger.error(`Error searching assets in GCP Storage:`, error);
      throw error;
    }
  }

  async doGetAssetUrl(params) {
    this.logger.info("Getting signed URL for asset", params.assetId);
    
    try {
      const url = await this.getGcpSignedUrl(params.assetId);
      return { 
        statusCode: 200, 
        body: { url } 
      };
    } catch (error) {
      this.logger.error(`Error getting asset URL for ${params.assetId}:`, error);
      throw error;
    }
  }

  async doGetAssetMetadata(params) {
    this.logger.info("Getting metadata for asset", params.assetId);
    
    try {
      const file = this.bucket.file(params.assetId);
      const [metadata] = await file.getMetadata();

      return {
        statusCode: 200,
        body: {
          metadata: {
            contentType: metadata.contentType,
            contentLength: metadata.size,
            lastModified: metadata.updated,
            created: metadata.timeCreated,
            etag: metadata.etag,
            generation: metadata.generation,
            storageClass: metadata.storageClass,
            crc32c: metadata.crc32c,
            md5Hash: metadata.md5Hash,
            ...metadata.metadata, // Custom metadata
          },
        },
      };
    } catch (error) {
      this.logger.error(`Error getting metadata for asset ${params.assetId}:`, error);
      throw error;
    }
  }
}

module.exports = GcpDamProvider; 